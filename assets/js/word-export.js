/**
 * ===================================================================
 * word-export.js  Word 文档导出工具（基于 docx.js 开源库）
 * ===================================================================
 * 功能：
 *  1. 单个学生学籍档案导出 docx（A4，含照片+基本信息+成绩+履历）
 *  2. 单个教师信息表导出 docx（A4，含照片+基本信息+履历）
 *  3. 班级全体学生汇总统计表导出 docx
 *
 * 依赖：
 *  - docx.js   https://unpkg.com/docx@8.5.0/build/index.umd.js
 *  - common.js (SJ.FileSaver)
 */

(function (global) {
    'use strict';

    var docxLib = (typeof require === 'function') ? (function () {
        try { return require('docx'); } catch (e) { return global.docx; }
    })() : global.docx;

    /**
     * 延迟取库：docx 页面用 <script async> 加载，可能晚于本文件执行完，
     * 因此不能在加载时一次性固定 docxLib，必须在真正使用时再解析一次。
     */
    function ensureLib() {
        if (docxLib && (docxLib.Packer || docxLib.Document)) return docxLib;
        if (global.docx && typeof global.docx === 'object' && (global.docx.Packer || global.docx.Document)) {
            docxLib = global.docx;
            return docxLib;
        }
        if (typeof require === 'function') {
            try { docxLib = require('docx'); } catch (e) { }
        }
        return docxLib;
    }

    function D(name) {
        var lib = ensureLib();
        if (!lib) return undefined;
        return lib[name];
    }

    var FONT = '宋体';

    function pad2(n) { return n < 10 ? '0' + n : '' + n; }

    function allBorders() {
        var onePtLine = { style: 'single', size: 8, color: '000000' };
        return {
            top: onePtLine, bottom: onePtLine, left: onePtLine, right: onePtLine,
            insideHorizontal: onePtLine, insideVertical: onePtLine
        };
    }

    function TextRunWrap(opts) {
        var TextRun = D('TextRun');
        return new TextRun(opts);
    }

    function cell(text, opts) {
        opts = opts || {};
        var Paragraph = D('Paragraph');
        var TableCell = D('TableCell');
        var AlignmentType = D('AlignmentType');
        var WidthType = D('WidthType');

        var textStr = String(text === undefined || text === null ? '' : text);
        var runOptsBase = { font: FONT, size: opts.size || 22 };
        if (opts.bold) runOptsBase.bold = true;
        if (opts.color) runOptsBase.color = opts.color;

        // 支持多行文本：按 \n 拆分，每行一个段落
        var lines = textStr.split('\n');
        var paragraphs = lines.map(function (line) {
            var runOpts = Object.assign({}, runOptsBase, { text: line });
            return new Paragraph({
                alignment: opts.align || AlignmentType.CENTER,
                children: [new TextRunWrap(runOpts)]
            });
        });

        var cellOpts = { children: paragraphs };
        if (opts.width && WidthType) cellOpts.width = { size: opts.width, type: WidthType.DXA };
        if (opts.shading) cellOpts.shading = { fill: opts.shading, type: 'clear', color: 'auto' };
        if (opts.columnSpan) cellOpts.columnSpan = opts.columnSpan;
        if (opts.rowSpan) cellOpts.rowSpan = opts.rowSpan;
        return new TableCell(cellOpts);
    }



    function makeRow(opts) {
        var TableRow = D('TableRow');
        return new TableRow(opts);
    }

    function titleParagraph(text, size, tight) {
        var Paragraph = D('Paragraph');
        var AlignmentType = D('AlignmentType');
        return new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: tight ? 60 : 200, after: tight ? 140 : 200 },
            children: [new TextRunWrap({ text: text, font: FONT, size: size || 32, bold: true })]
        });
    }


    function normalParagraph(text, size) {
        var Paragraph = D('Paragraph');
        return new Paragraph({
            spacing: { after: 100 },
            children: [new TextRunWrap({ text: text, font: FONT, size: size || 22 })]
        });
    }

    /**
     * 文件头（红头/蓝头）：与「办公室发布通知」导出一致的版式
     * headType: 'red' | 'blue' | ''（空 = 不加文件头）
     */
    var HEAD_IMG_W = 590;      // pt
    var HEAD_IMG_H = 124;      // pt

    function b64ToBytes(b64) {
        var bin = atob(b64);
        var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return bytes;
    }

    function headBlocks(headType) {
        if (!headType) return [];
        var Paragraph = D('Paragraph');
        var AlignmentType = D('AlignmentType');
        var ImageRun = D('ImageRun');
        var DA = (global.SJ_DOC_ASSETS || {});
        var asset = headType === 'blue' ? DA.headBlue : DA.headRed;
        var schoolName = (global.SJ && SJ.SCHOOL && SJ.SCHOOL.nameCN) ? SJ.SCHOOL.nameCN : '榮玲康胶队中小学';

        if (asset && asset.b64 && ImageRun) {
            try {
                return [new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { before: 0, after: 160 },
                    children: [new ImageRun({
                        data: b64ToBytes(asset.b64),
                        type: 'png',
                        transformation: { width: HEAD_IMG_W, height: HEAD_IMG_H }
                    })]
                })];
            } catch (e) {
                console.warn('[WordExport] 文件头图片插入失败，改用彩色文字头:', e);
            }
        }
        var color = headType === 'blue' ? '0000CC' : 'D40000';
        return [new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 260 },
            children: [new TextRunWrap({ text: schoolName + '文件', font: FONT, size: 56, bold: true, color: color })]
        })];
    }

    /**
     * 落款：校名 + 成文日期，整体靠右（与「办公室发布通知」一致：居中 + 左缩进实现整块右靠）
     * 字重粗体、14 号（size 28）
     */
    function signBlocks(compact) {
        var Paragraph = D('Paragraph');
        var AlignmentType = D('AlignmentType');
        var schoolName = (global.SJ && SJ.SCHOOL && SJ.SCHOOL.nameCN) ? SJ.SCHOOL.nameCN : '榮玲康胶队中小学';
        var d = new Date();
        var dateStr = d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
        var lines = [schoolName, dateStr];
        // 中文全角 320 缇、半角 160 缇，估算整块宽度，用于把落款推到版心右侧留两字
        var tw = function (t) {
            return String(t).split('').reduce(function (n, c) {
                return n + (/[\x00-\xff]/.test(c) ? 160 : 320);
            }, 0);
        };
        var maxW = 0;
        lines.forEach(function (t) { maxW = Math.max(maxW, tw(t)); });
        var signLeft = Math.max(0, TR_TOTAL - 1280 - maxW);
        var out = [new Paragraph({
            spacing: { before: compact ? 60 : 240, after: 0 },
            children: [new TextRunWrap({ text: '', font: FONT, size: 21 })]
        })];
        lines.forEach(function (t) {
            out.push(new Paragraph({
                alignment: AlignmentType.CENTER,
                indent: { left: signLeft },
                spacing: { before: 0, after: 40, line: 300, lineRule: 'atLeast' },
                children: [new TextRunWrap({ text: t, font: FONT, size: 28, bold: true })]
            }));
        });
        return out;
    }

    /**
     * base64 dataUrl → ArrayBuffer（供 docx.js ImageRun 使用）
     */
    function dataUrlToArrayBuffer(dataUrl) {
        if (!dataUrl || typeof dataUrl !== 'string' || dataUrl.indexOf('base64') === -1) return null;
        try {
            var base64 = dataUrl.split(',')[1];
            var binary = atob(base64);
            var bytes = new Uint8Array(binary.length);
            for (var i = 0; i < binary.length; i++) {
                bytes[i] = binary.charCodeAt(i);
            }
            return bytes.buffer;
        } catch (e) {
            return null;
        }
    }





    /* =========================================================
     * 导出 1：学生学籍档案（含照片 + 基本信息 + 成绩 + 履历）
     * ========================================================= */
    function _alert(msg) {
        if (global.SJ && global.SJ.Utils) {
            global.SJ.Utils.alert(msg, 'error');
        } else {
            alert(msg);
        }
    }
    // ---------------- 学生学籍详情表：与页面 A4 版式一致 ----------------
    var SS_TERM_TITLE = function (term) {
        var t = String(term || '').replace(/^(\d{4}-\d{4})/, '$1学年');
        return t ? t + '学生学籍详情表' : '学生学籍详情表';
    };

    function ssBoarderText(v) {
        return v === '1' ? '住校' : (v === '0' ? '走读' : (v === '2' ? '胶农' : (v === '3' ? '走读+胶农' : (v === '4' ? '住校+胶农' : ''))));
    }

    function buildStudentSheetBlocks(student, scores, resumes, photoDataUrl, className, termTitle, photoSize, moralRecords) {
        var AlignmentType = D('AlignmentType');
        var blocks = [];
        var s = student || {};

        function head(text, span) { return { text: text, span: span, bold: true, shading: TR_BAND_FILL, size: 20 }; }
        function lbl(text, span) { return { text: text, span: span || 1, bold: true, shading: TR_LBL_FILL, size: 18 }; }
        function val(text, span) { return { text: (text === undefined || text === null || text === '') ? '' : text, span: span || 1, align: AlignmentType.LEFT, size: 18 }; }

        // ① 基本信息：7 列 A–G，照片占 G 列跨 3 行，类型行合并到照片下方
        var C7 = trWidths([11, 18, 9, 17, 9, 17, 19]);
        blocks.push(trTable([11, 18, 9, 17, 9, 17, 19], [
            trRow(C7, [{ text: '基本信息', span: 6, bold: true, shading: TR_BAND_FILL, size: 20 }, { text: '照片', bold: true, shading: TR_BAND_FILL, size: 20 }]),
            trRow(C7, [
                lbl('学籍号'), val(s.studentNo || '-'),
                lbl('姓名'), val(s.name || '-'),
                lbl('性别'), val(s.gender || '-'),
                { photo: photoDataUrl, rowSpan: 4, photoBox: { maxW: 89, maxH: 117, prepared: photoSize } }
            ], { height: { value: 620, rule: 'atLeast' } }),
            trRow(C7, [
                lbl('籍贯'), val(s.nativePlace || '-'),
                lbl('民族'), val(s.ethnicity || '-'),
                lbl('出生日期'), val(formatDateCN(s.birthday) || '-')
            ], { height: { value: 620, rule: 'atLeast' } }),
            trRow(C7, [
                lbl('家庭住址'), val(s.address || '-', 3),
                lbl('监护人'), val(s.guardianName || '-')
            ], { height: { value: 620, rule: 'atLeast' } }),
            trRow(C7, [
                lbl('监护人电话'), val(s.guardianPhone || '-'),
                lbl('入学时间'), val(formatDateCN(s.enrollDate) || '-'),
                lbl('所属班级'), val(className || '-')
            ], { height: { value: 620, rule: 'atLeast' } }),
            trRow(C7, [
                lbl('住校情况'), val(ssBoarderText(s.boarder) || '-'),
                lbl('类型'), val(s.remark || '-', 4)
            ], { height: { value: 520, rule: 'atLeast' } })
        ]));

        // ② 成绩记录（6 个可见列，考试类型合并 E:F）
        var SC = [8, 24, 14, 12, 10, 10, 22];
        var sc = trWidths(SC);
        var scoreRows = [
            trRow(sc, [head('成绩记录', 7)]),
            trRow(sc, [
                head('序号'), head('学科'), head('分数'), head('等级'),
                head('考试类型', 2), head('考试时间')
            ])
        ];
        var scoreList = (scores || []).filter(function (x) {
            return x && (x.subject || x.score || x.level || x.examType || x.examDate);
        });
        if (scoreList.length === 0) {
            scoreRows.push(trRow(sc, [
                { text: '-', align: AlignmentType.CENTER }, { text: '暂无成绩记录', align: AlignmentType.CENTER, span: 5 },
                { text: '' }
            ], { height: { value: 460, rule: 'atLeast' } }));
        } else {
            scoreList.forEach(function (x, i) {
                var scNum = parseFloat(x.score);
                var lv = x.level || (isNaN(scNum) ? '' : (scNum >= 90 ? '优秀' : (scNum >= 75 ? '良好' : (scNum >= 60 ? '及格' : '不及格'))));
                scoreRows.push(trRow(sc, [
                    { text: String(i + 1), align: AlignmentType.CENTER },
                    { text: x.subject || '', align: AlignmentType.CENTER },
                    { text: (x.score === undefined || x.score === null || x.score === '') ? '' : String(x.score), align: AlignmentType.CENTER },
                    { text: lv, align: AlignmentType.CENTER },
                    { text: x.examType || '', align: AlignmentType.CENTER, span: 2 },
                    { text: x.examDate || '', align: AlignmentType.CENTER }
                ], { height: { value: 460, rule: 'atLeast' } }));
            });
        }
        blocks.push(trTable(SC, scoreRows));

        // ③ 在校情况（序号 + 内容跨 6 列）：手动录入条目 + 德育管理记录
        var RS = [8, 92];
        var rc = trWidths(RS);
        var resumeList = (resumes || []).filter(function (r) { return r && (r.remark || r.content || r.text); });
        var resumeRows = [trRow(rc, [head('在校情况', 2)])];
        var resumeTexts = resumeList.map(function (r) {
            return String(r.remark || r.content || r.text).replace(/\n/g, '　');
        });
        // 德育管理记录：每月一行「学期 月 德育：扣X 加Y 累计Z分」，扣分/加分事项写在括号里
        (moralRecords || []).forEach(function (mr) {
            var ded = 0, add = 0;
            var dedTxt = (mr.deductions || []).map(function (d) {
                var c = d.count || 1; ded += (d.score || 0) * c;
                return d.text + (c > 1 ? '×' + c : '');
            }).join('、');
            var addTxt = (mr.additions || []).map(function (d) {
                var c = d.count || 1; add += (d.score || 0) * c;
                return d.text + (c > 1 ? '×' + c : '');
            }).join('、');
            var total = (mr.total !== undefined && mr.total !== null) ? mr.total : (100 - ded + add);
            var parts = [];
            parts.push((mr.term || '') + (mr.month ? ' ' + mr.month + '月' : '') + '德育：');
            parts.push('扣' + ded + '分' + (dedTxt ? '（' + dedTxt + '）' : ''));
            parts.push('加' + add + '分' + (addTxt ? '（' + addTxt + '）' : ''));
            parts.push('考勤和德育' + total + '分');
            resumeTexts.push(parts.join(' '));
        });
        if (resumeTexts.length === 0) {
            resumeRows.push(trRow(rc, [
                { text: '' }, { text: '暂无在校情况记录', align: AlignmentType.CENTER }
            ], { height: { value: 460, rule: 'atLeast' } }));
        } else {
            resumeTexts.forEach(function (txt, i) {
                resumeRows.push(trRow(rc, [
                    { text: String(i + 1), align: AlignmentType.CENTER },
                    { text: txt, align: AlignmentType.LEFT }
                ], { height: { value: 460, rule: 'atLeast' } }));
            });
        }
        blocks.push(trTable(RS, resumeRows));

        return blocks;
    }

    function exportStudentProfile(student, opts) {
        if (!ensureLib()) {
            console.error('[WordExport] 未检测到 docx.js 库');
            _alert('导出失败：docx.js 库未加载，请检查网络连接');
            return Promise.resolve(false);
        }

        var Packer = D('Packer');
        var Document = D('Document');
        if (!Packer || !Packer.toBlob || !Document) {
            console.error('[WordExport] docx.js 库不完整: Packer=', Packer, 'Document=', Document);
            _alert('导出失败：docx.js 库版本不兼容');
            return Promise.resolve(false);
        }

        opts = opts || {};
        var scores = opts.scores || [];
        var resumes = opts.resumes || [];
        var photo = opts.photo || student.photo || '';
        var className = opts.className || student.className || student.gradeName || '';
        var termTitle = SS_TERM_TITLE(opts.term || student.term || (global.SJ && SJ.Utils && SJ.Utils.getCurrentTerm ? SJ.Utils.getCurrentTerm() : ''));

        return fitPhotoToBox(photo, 89, 117).then(function (photoSize) {
            if (photoSize && photoSize.dataUrl) photo = photoSize.dataUrl;
            var PageOrientation = D('PageOrientation');
            var convertInchesToTwip = D('convertInchesToTwip') || function (inch) { return inch * 1440; };

            var docChildren = headBlocks(opts.headType).concat([
                titleParagraph(termTitle, 32)
            ]);

            buildStudentSheetBlocks(student, scores, resumes, photo, className, termTitle, photoSize, opts.moralRecords || []).forEach(function (b) {
                docChildren.push(b);
            });
            signBlocks(!!opts.headType).forEach(function (b) { docChildren.push(b); });

            var doc = new Document({
                sections: [{
                    properties: {
                        page: {
                            size: { orientation: PageOrientation.PORTRAIT },
                            margin: {
                                top: convertInchesToTwip(0.55),
                                bottom: convertInchesToTwip(0.55),
                                left: convertInchesToTwip(0.5),
                                right: convertInchesToTwip(0.5)
                            }
                        }
                    },
                    children: docChildren
                }]
            });

            var fileName = opts.fileName || buildDocName([
                currentTermName(), currentDept(),
                '学生学籍详情表' + ((student.name || '') ? '_' + student.name : ''),
                '导出'
            ]);
            return Packer.toBlob(doc).then(function (blob) {
                if (!blob || blob.size === 0) {
                    _alert('导出失败：生成的文件为空');
                    return false;
                }
                return global.SJ.FileSaver.save(blob, fileName);
            }).catch(function (e) {
                console.error('[WordExport] 生成学生学籍详情表docx失败:', e);
                _alert('导出失败：' + (e.message || e));
                return false;
            });
        });
    }


    /* =========================================================
     * 导出 2：教师个人简历表（含照片 + 基本信息 + 履历）
     * ========================================================= */
    // ---------------- 教师个人简历表：与页面版式一致 ----------------
    var TR_TOTAL = 10000;                       // 表格总宽（twips）
    // 页面 9 列比例：9.2 / 20.5 / 9.4 / 14 / 4.5 / 13 / 7.7 / 7.7 / 14
    var TR_COLS = [13, 13, 9, 13, 9, 9, 9, 6, 19];
    var TR_LBL_FILL = 'F2F2F2';
    var TR_BAND_FILL = 'ACB9CA';

    function trWidths(pcts, total) {
        total = total || TR_TOTAL;
        var w = pcts.map(function (p) { return Math.round(p / 100 * total); });
        var diff = total - w.reduce(function (a, b) { return a + b; }, 0);
        w[w.length - 1] += diff;                 // 抹平取整误差，保证总宽一致
        return w;
    }

    function trCell(text, o) {
        o = o || {};
        var Paragraph = D('Paragraph');
        var TableCell = D('TableCell');
        var AlignmentType = D('AlignmentType');
        var WidthType = D('WidthType');

        var txt = (text === undefined || text === null || text === '') ? (o.blankText || '') : String(text);
        var lines = txt.split('\n');
        var paragraphs = lines.map(function (line) {
            var runOpts = { font: FONT, size: o.size || 20, text: line };
            if (o.bold) runOpts.bold = true;
            return new Paragraph({
                alignment: o.align || AlignmentType.CENTER,
                spacing: { before: 20, after: 20, line: 240 },
                children: [new TextRunWrap(runOpts)]
            });
        });
        var cellOpts = { children: paragraphs, verticalAlign: 'center' };
        if (o.width && WidthType) cellOpts.width = { size: o.width, type: WidthType.DXA };
        if (o.shading) cellOpts.shading = { fill: o.shading, type: 'clear', color: 'auto' };
        if (o.span && o.span > 1) cellOpts.columnSpan = o.span;
        if (o.rowSpan && o.rowSpan > 1) cellOpts.rowSpan = o.rowSpan;
        return new TableCell(cellOpts);
    }

    /**
     * 把照片按单元格内框「等比裁剪后铺满」（cover，不拉伸不变形）
     * 返回 { dataUrl, w, h }，w/h 为 96dpi 像素（= pt * 4/3），供 ImageRun.transformation 直用
     */
    function fitPhotoToBox(dataUrl, boxW, boxH) {
        return new Promise(function (resolve) {
            if (!dataUrl || typeof dataUrl !== 'string' || dataUrl.indexOf('base64') === -1) return resolve(null);
            var img = new Image();
            img.onload = function () {
                try {
                    var targetRatio = boxW / boxH;
                    var sw = img.naturalWidth, sh = img.naturalHeight;
                    var cw = sw, ch = sh, sx = 0, sy = 0;
                    if (sw / sh > targetRatio) {
                        cw = Math.round(sh * targetRatio);
                        sx = Math.round((sw - cw) / 2);
                    } else {
                        ch = Math.round(sw / targetRatio);
                        sy = Math.round((sh - ch) / 2);
                    }
                    // 出图像素按 300DPI 提高（更清晰），但显示尺寸仍按 96dpi 换算，保持版面不变。
                    // 缩放系数同时受源图裁剪尺寸限制，避免小图被放大后发虚或比例失真。
                    var dpiScale = 300 / 72;
                    var scale = Math.min(dpiScale, cw / boxW, ch / boxH);
                    var outW = Math.max(1, Math.round(boxW * scale));
                    var outH = Math.max(1, Math.round(boxH * scale));
                    var cv = document.createElement('canvas');
                    cv.width = outW;
                    cv.height = outH;
                    var ctx = cv.getContext('2d');
                    ctx.fillStyle = '#FFFFFF';
                    ctx.fillRect(0, 0, outW, outH);
                    ctx.imageSmoothingEnabled = true;
                    ctx.imageSmoothingQuality = 'high';
                    ctx.drawImage(img, sx, sy, cw, ch, 0, 0, outW, outH);
                    resolve({
                        dataUrl: cv.toDataURL('image/jpeg', 0.94),
                        w: outW, h: outH,
                        // 显示尺寸（Word 中占位）：沿用原 96dpi 换算，不受清晰度提升影响
                        dispW: Math.max(1, Math.round(boxW * 4 / 3)),
                        dispH: Math.max(1, Math.round(boxH * 4 / 3))
                    });
                } catch (e) {
                    console.warn('[WordExport] 照片裁剪失败，回退等比缩放:', e);
                    resolve(null);
                }
            };
            img.onerror = function () { resolve(null); };
            img.src = dataUrl;
        });
    }

    /**
     * 照片单元格：默认「裁剪后铺满整格」；无裁剪结果时回退等比缩放
     * box: { maxW, maxH, prepared:{dataUrl,w,h} } —— 单位 pt / 96dpi px
     */
    function trPhotoCell(dataUrl, rowSpan, width, box) {
        var ImageRun = D('ImageRun');
        var Paragraph = D('Paragraph');
        var TableCell = D('TableCell');
        var AlignmentType = D('AlignmentType');
        var WidthType = D('WidthType');

        var prepared = (box && box.prepared) || null;
        var useUrl = prepared ? prepared.dataUrl : dataUrl;
        var buf = useUrl ? dataUrlToArrayBuffer(useUrl) : null;
        var children;
        if (buf && ImageRun) {
            var maxW = (box && box.maxW) || 90;
            var maxH = (box && box.maxH) || 120;
            var dim;
            if (prepared) {
                // 图片字节按高分辨率存（清晰），版面尺寸仍用 dispW/dispH（不放大）
                dim = { width: prepared.dispW || prepared.w, height: prepared.dispH || prepared.h };
            } else {
                var size = box && box.size;
                dim = { width: maxW * 4 / 3, height: maxH * 4 / 3 };
                if (size && size.w > 0 && size.h > 0) {
                    var scale = Math.min(maxW / size.w, maxH / size.h);
                    dim = { width: Math.round(size.w * scale * 4 / 3), height: Math.round(size.h * scale * 4 / 3) };
                }
            }
            children = [new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 0, line: 240 },
                children: [new ImageRun({ data: buf, transformation: dim })]
            })];
        } else {
            children = [
                new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRunWrap({ text: '照　片', font: FONT, size: 20, color: '666666' })] }),
                new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRunWrap({ text: '（未上传）', font: FONT, size: 16, color: '999999' })] })
            ];
        }
        var cellOpts = { children: children, verticalAlign: 'center', rowSpan: rowSpan || 1 };
        if (width && WidthType) cellOpts.width = { size: width, type: WidthType.DXA };
        return new TableCell(cellOpts);
    }

    /**
     * 按列宽数组构造一行：每个单元格显式给 DXA 宽度，跨列时累加，避免 Word 均分
     * defs: [{text, span, bold, shading, align, rowSpan, photo}]
     */
    function trRow(cols, defs, rowOpts) {
        var c = 0;
        var cells = [];
        defs.forEach(function (d) {
            var span = d.span || 1;
            var w = 0;
            for (var i = 0; i < span && (c + i) < cols.length; i++) w += cols[c + i];
            if (d.photo !== undefined) {
                cells.push(trPhotoCell(d.photo, d.rowSpan || 1, w, d.photoBox));
            } else {
                cells.push(trCell(d.text, {
                    bold: d.bold, shading: d.shading, align: d.align,
                    span: span, width: w, rowSpan: d.rowSpan, size: d.size
                }));
            }
            c += span;
        });
        return makeRow({ height: (rowOpts && rowOpts.height) || undefined, children: cells });
    }

    function trTable(colPcts, rows) {
        var Table = D('Table');
        var WidthType = D('WidthType');
        var TableLayoutType = D('TableLayoutType');
        var opts = {
            width: { size: TR_TOTAL, type: WidthType.DXA },
            columnWidths: trWidths(colPcts),
            borders: allBorders(),
            margins: { top: 30, bottom: 30, left: 60, right: 60, marginUnitType: WidthType.DXA },
            rows: rows
        };
        if (TableLayoutType && TableLayoutType.FIXED) opts.layout = TableLayoutType.FIXED;
        return new Table(opts);
    }

    function trDate(v) {
        if (!v) return '';
        var d = formatDateCN(v);
        return d || v;
    }

    function trRange(r) {
        var s = trDate(r.startDate);
        var e = trDate(r.endDate);
        return s + (e ? (s ? ' 至 ' : '') + e : '');
    }

    // 与页面一致的四段信息表 + 三段记录表
    function buildTeacherResumeBlocks(teacher, resumes, photoDataUrl, photoSize, withHead) {
        var AlignmentType = D('AlignmentType');
        var blocks = [];
        var t = teacher || {};
        var list = resumes || [];

        var trainingList = list.filter(function (r) { return /培训|进修/.test(r.type || ''); });
        var honorList = list.filter(function (r) { return /荣誉|奖励|获奖|奖项/.test(r.type || ''); });
        var workList = list.filter(function (r) {
            return trainingList.indexOf(r) === -1 && honorList.indexOf(r) === -1;
        });

        function lbl(text, span, size) { return { text: text, span: span || 1, bold: true, shading: TR_LBL_FILL, size: size || 18 }; }
        function val(text, span) { return { text: text, span: span || 1, align: AlignmentType.LEFT, blankText: '' }; }
        function band(text, colCount) { return { text: text, span: colCount, bold: true, shading: TR_BAND_FILL, size: 21 }; }

        var C = trWidths(TR_COLS);
        var H = { height: { value: withHead ? 430 : 560, rule: 'atLeast' } };
        var H2 = { height: { value: withHead ? 410 : 520, rule: 'atLeast' } };
        var H3 = { height: { value: withHead ? 370 : 480, rule: 'atLeast' } };

        // ① 基本信息（照片占第 9 列，跨 4 行）
        blocks.push(trTable(TR_COLS, [
            trRow(C, [band('基本信息', 9)]),
            trRow(C, [
                lbl('姓　名'), val(t.name),
                lbl('性　别'), val(t.gender),
                lbl('出生日期', 2), val(trDate(t.birthday), 2),
                { photo: photoDataUrl, rowSpan: 4, photoBox: { maxW: 89, maxH: 109, prepared: photoSize } }
            ], H),
            trRow(C, [
                lbl('民　族'), val(t.ethnicity),
                lbl('政治面貌'), val(t.politicalStatus),
                lbl('入伍(党、团)时间', 2, 18), val(t.militaryDate, 2)
            ], H),
            trRow(C, [
                lbl('籍　贯'), val(t.nativePlace),
                lbl('身份证号'), val(t.idCard, 3),
                lbl('婚姻状况'), val(t.maritalStatus)
            ], H),
            trRow(C, [
                lbl('现住址'), val(t.address, 3),
                lbl('联系电话', 2), val([t.phone, t.phone2].filter(function (x) { return x; }).join(' / '), 2)
            ], H)
        ]));

        // ② 学历学位信息
        blocks.push(trTable(TR_COLS, [
            trRow(C, [band('学历学位信息', 9)]),
            trRow(C, [
                lbl('最高学历'), val(t.highestEducation || t.education),
                lbl('最高学位'), val(t.highestDegree || t.degree),
                lbl('毕业院校', 2), val(t.graduateSchool, 3)
            ], H2),
            trRow(C, [
                lbl('毕业时间'), val(trDate(t.graduationDate), 2),
                lbl('所学专业'), val(t.major, 5)
            ], H2)
        ]));

        // ③ 工作与岗位信息
        blocks.push(trTable(TR_COLS, [
            trRow(C, [band('工作与岗位信息', 9)]),
            trRow(C, [
                lbl('参加工作年月'), val(t.workStartDate),
                lbl('任职年月'), val(t.appointmentDate || t.hireDate),
                lbl('任教学科', 2), val(t.teachingSubject || t.subject, 3)
            ], H2),
            trRow(C, [
                lbl('职　务'), val(t.position),
                lbl('兼任职务'), val(t.concurrentPosition),
                lbl('任教学段', 2), val(t.teachingStage, 3)
            ], H2),
            trRow(C, [
                lbl('教　龄'), val(t.teachingAge),
                lbl('月　薪'), val(t.salary),
                lbl('公派/军籍/外聘', 3), val(t.employmentType, 2)
            ], H2)
        ]));

        // ④ 其他信息（工作经历 / 培训进修 / 所获荣誉）
        blocks.push(trTable(TR_COLS, [trRow(C, [band('其他信息', 9)])]));

        function recordTable(rowList, titleLines, colPcts, headers, mapRow) {
            var cols = trWidths(colPcts);
            var count = Math.max(3, rowList.length + 1);
            var headDefs = [{ text: titleLines, bold: true, shading: TR_LBL_FILL, rowSpan: count + 1, size: 18 }];
            headers.forEach(function (h) { headDefs.push({ text: h, bold: true, shading: TR_LBL_FILL }); });
            var rows = [trRow(cols, headDefs)];
            for (var i = 0; i < count; i++) {
                var vals = mapRow(rowList[i] || {});
                rows.push(trRow(cols, vals.map(function (v) {
                    return { text: v, align: AlignmentType.LEFT, blankText: '' };
                }), H3));
            }
            return trTable(colPcts, rows);
        }

        blocks.push(recordTable(workList, '工\n作\n经\n历', [4.6, 25.1, 27.8, 24.8, 17.7],
            ['起止时间', '工作单位', '职务/岗位', '备　注'],
            function (r) { return [trRange(r), r.org || '', r.title || '', r.remark || '']; }));

        blocks.push(recordTable(trainingList, '培\n训\n进\n修\n记\n录', [4.6, 29.7, 18.7, 25.2, 21.8],
            ['培训/进修项目', '培训单位', '培训时间', '证书/考核情况'],
            function (r) { return [r.title || '', r.org || '', trRange(r), r.certificate || r.assessment || r.remark || '']; }));

        blocks.push(recordTable(honorList, '所\n获\n荣\n誉', [4.6, 34.3, 39.3, 7.7, 14.1],
            ['荣誉/奖项名称', '授予单位', '级　别', '获奖时间'],
            function (r) { return [r.title || r.remark || '', r.org || '', r.level || '', trDate(r.awardDate || r.startDate)]; }));

        return blocks;
    }

    function exportTeacherProfile(teacher, opts) {
        if (!ensureLib()) {
            console.error('[WordExport] 未检测到 docx.js 库');
            _alert('导出失败：docx.js 库未加载，请检查网络连接');
            return Promise.resolve(false);
        }

        var Packer = D('Packer');
        var Document = D('Document');
        if (!Packer || !Packer.toBlob || !Document) {
            console.error('[WordExport] docx.js 库不完整: Packer=', Packer, 'Document=', Document);
            _alert('导出失败：docx.js 库版本不兼容');
            return Promise.resolve(false);
        }

        opts = opts || {};
        var resumes = opts.resumes || [];
        var photo = opts.photo || teacher.photo || '';

        return fitPhotoToBox(photo, 89, 109).then(function (photoSize) {
            if (photoSize && photoSize.dataUrl) photo = photoSize.dataUrl;
            var PageOrientation = D('PageOrientation');
            var convertInchesToTwip = D('convertInchesToTwip') || function (inch) { return inch * 1440; };

            var schoolName = (global.SJ && SJ.SCHOOL && SJ.SCHOOL.nameCN) ? SJ.SCHOOL.nameCN : '榮玲康胶队中小学';

            var docChildren = headBlocks(opts.headType).concat([
                titleParagraph(schoolName + '教师个人简历表', 34, !!opts.headType)
            ]);

            buildTeacherResumeBlocks(teacher, resumes, photo, photoSize, !!opts.headType).forEach(function (b) {
                docChildren.push(b);
            });
            signBlocks(!!opts.headType).forEach(function (b) { docChildren.push(b); });

            var doc = new Document({
                sections: [{
                    properties: {
                        page: {
                            size: { orientation: PageOrientation.PORTRAIT },
                            margin: {
                                top: convertInchesToTwip(0.55),
                                bottom: convertInchesToTwip(0.55),
                                left: convertInchesToTwip(0.5),
                                right: convertInchesToTwip(0.5)
                            }
                        }
                    },
                    children: docChildren
                }]
            });

            var fileName = opts.fileName || buildDocName([
                currentTermName(), currentDept(),
                '教师个人简历表' + ((teacher.name || '') ? '_' + teacher.name : ''),
                '导出'
            ]);
            return Packer.toBlob(doc).then(function (blob) {
                if (!blob || blob.size === 0) {
                    _alert('导出失败：生成的文件为空');
                    return false;
                }
                return global.SJ.FileSaver.save(blob, fileName);
            }).catch(function (e) {
                console.error('[WordExport] 生成教师个人简历表docx失败:', e);
                _alert('导出失败：' + (e.message || e));
                return false;
            });
        });
    }



    /* =========================================================
     * 导出 3：班级汇总统计表（保持不变）
     * ========================================================= */
    function exportClassSummary(students, classInfo, optsOrFileName) {
        if (!ensureLib()) {
            console.error('[WordExport] 未检测到 docx.js 库');
            return Promise.resolve(null);
        }
        var Document = D('Document');
        var Packer = D('Packer');
        var Table = D('Table');
        var WidthType = D('WidthType');
        var PageOrientation = D('PageOrientation');
        var convertInchesToTwip = D('convertInchesToTwip') || function (inch) { return inch * 1440; };

        students = students || [];
        classInfo = classInfo || {};
        var opts = (typeof optsOrFileName === 'object' && optsOrFileName !== null) ? optsOrFileName : {};
        var fileName = (typeof optsOrFileName === 'string') ? optsOrFileName : null;

        var isGrouped = !!opts.grouped && Array.isArray(opts.groups);
        var gm = opts.gm || {};
        var cm = opts.cm || {};

;

        var headerRow = makeRow({
            tableHeader: true,
            children: [
                cell('序号',    { bold: true, shading: 'D9E1F2', width: 600 }),
                cell('学籍号',  { bold: true, shading: 'D9E1F2', width: 1400 }),
                cell('姓名',    { bold: true, shading: 'D9E1F2', width: 900 }),
                cell('性别',    { bold: true, shading: 'D9E1F2', width: 600 }),
                cell('籍贯',    { bold: true, shading: 'D9E1F2', width: 1200 }),
                cell('民族',    { bold: true, shading: 'D9E1F2', width: 800 }),
                cell('出生日期', { bold: true, shading: 'D9E1F2', width: 1200 }),
                cell('家庭地址', { bold: true, shading: 'D9E1F2', width: 2000 }),
                cell('监护人',   { bold: true, shading: 'D9E1F2', width: 1000 }),
                cell('联系电话', { bold: true, shading: 'D9E1F2', width: 1300 }),
                cell('入学时间', { bold: true, shading: 'D9E1F2', width: 1200 }),
                cell('年级',    { bold: true, shading: 'D9E1F2', width: 1000 }),
                cell('班级',    { bold: true, shading: 'D9E1F2', width: 1000 }),
                cell('住宿情况', { bold: true, shading: 'D9E1F2', width: 800 }),
                cell('类型',    { bold: true, shading: 'D9E1F2', width: 800 })
            ]
        });

        function buildDataRows(groupStudents) {
            groupStudents = groupStudents || [];
            var dataRows = groupStudents.map(function (s, idx) {
                var gradeName = '', className = '';
                if (s.classId) {
                    var cObj = classes.filter(function(c){return c.id===s.classId;})[0];
                    if (cObj) {
                        className = cObj.name || '';
                        var gObj = grades.filter(function(g){return g.id===cObj.gradeId;})[0];
                        if (gObj) gradeName = gObj.name || '';
                    }
                }
                return makeRow({
                    children: [
                        cell(idx + 1), cell(s.studentNo || '-'), cell(s.name || '-'), cell(s.gender || '-'),
                        cell(s.nativePlace || '-'), cell(s.ethnicity || '-'), cell(formatDateCN(s.birthday) || '-'),
                        cell(s.address || '-'), cell(s.guardianName || '-'), cell(s.guardianPhone || '-'),
                        cell(formatDateCN(s.enrollDate) || '-'),
                        cell(gradeName || '-'), cell(className || '-'),
                        cell(s.boarder === '1' || s.boarder === '4' ? '住校' : (s.boarder === '0' || s.boarder === '3' ? '走读' : '-')),
                        cell(((s.remark || '') + ((global.SJ && global.SJ.MoveNote && global.SJ.MoveNote.text(s)) ? '（' + global.SJ.MoveNote.text(s) + '）' : '')) || '-')
                    ]
                });
            });
            if (dataRows.length === 0) {
                dataRows.push(makeRow({ children: [cell('（暂无学生数据）', { columnSpan: 15 })] }));
            }
            return dataRows;
        }

        function makeSummaryRows(groupStudents) {
            groupStudents = groupStudents || [];
            var maleCount = groupStudents.filter(function (s) { return s.gender === '男'; }).length;
            var femaleCount = groupStudents.filter(function (s) { return s.gender === '女'; }).length;
            var boarderCount = groupStudents.filter(function (s) { return s.boarder === '1' || s.boarder === '4' || s.liveInSchool === '1'; }).length;
            var dayCount = groupStudents.filter(function (s) { return s.boarder === '0' || s.boarder === '3'; }).length;
            return [
                makeRow({
                    children: [
                        cell('合计 ' + groupStudents.length + ' 名', { bold: true, shading: 'F2F2F2', columnSpan: 3 }),
                        cell('男 ' + maleCount + ' 名', { bold: true, shading: 'F2F2F2', columnSpan: 3 }),
                        cell('女 ' + femaleCount + ' 名', { bold: true, shading: 'F2F2F2', columnSpan: 3 }),
                        cell('住校生 ' + boarderCount + ' 名', { bold: true, shading: 'F2F2F2', columnSpan: 3 }),
                        cell('走读生 ' + dayCount + ' 名', { bold: true, shading: 'F2F2F2', columnSpan: 3 })
                    ]
                }),
                makeRow({
                    children: [
                        cell('', { shading: 'F2F2F2', columnSpan: 3 }),
                        cell('', { shading: 'F2F2F2', columnSpan: 3 }),
                        cell('制表单位：' + SJ.SCHOOL.nameCN, { bold: true, shading: 'F2F2F2', columnSpan: 3 }),
                        cell('制表日期：' + formatDateCN(), { bold: true, shading: 'F2F2F2', columnSpan: 3 }),
                        cell('', { shading: 'F2F2F2', columnSpan: 3 })
                    ]
                })
            ];
        }

        // 学校名称段落（共用）
        var schoolMM = new Paragraph({
            alignment: D('AlignmentType').CENTER,
            spacing: { after: 60 },
            children: [new TextRunWrap({ text: SJ.SCHOOL.nameMM, font: FONT, size: 18, color: 'C00000' })]
        });
        var schoolWA = new Paragraph({
            alignment: D('AlignmentType').CENTER,
            spacing: { after: 60 },
            children: [new TextRunWrap({ text: SJ.SCHOOL.nameWA, font: FONT, size: 18, color: 'C00000' })]
        });
        var schoolCN = new Paragraph({
            alignment: D('AlignmentType').CENTER,
            spacing: { after: 100 },
            children: [new TextRunWrap({ text: SJ.SCHOOL.nameCN, font: FONT, size: 28, bold: true, color: 'C00000' })]
        });

        var sectionChildren = [schoolMM, schoolWA, schoolCN];

        if (isGrouped) {
            // --- 分组模式 ---
            var groups = opts.groups;
            groups.forEach(function (g, gIdx) {
                if (gIdx > 0) {
                    var PageBreakClass = D('PageBreak');
                    if (PageBreakClass) {
                        sectionChildren.push(new Paragraph({ children: [new PageBreakClass()] }));
                    } else {
                        sectionChildren.push(new Paragraph({ children: [new TextRunWrap({ text: '（分页）' })] }));
                    }
                }

                var groupTitle = titleParagraph(
                    (g.gradeName || '') + (g.className || '') + ' 学生名册', 28
                );
                var groupSub = new Paragraph({
                    alignment: D('AlignmentType').LEFT,
                    spacing: { after: 100 },
                    children: [new TextRunWrap({
                        text: '年级：' + (g.gradeName || '-') + '    班级：' + (g.className || '-') + '    班主任：' + (g.headTeacher || '未设置'),
                        font: FONT, size: 20, color: '666666'
                    })]
                });

                var groupDataRows = buildDataRows(g.students);
                var summaryRows = makeSummaryRows(g.students);
                var fullTbl = new Table({
                    width: { size: 100, type: WidthType.PERCENTAGE },
                    borders: allBorders(),
                    rows: [headerRow].concat(groupDataRows).concat(summaryRows)
                });

                sectionChildren.push(groupTitle, groupSub, fullTbl);
            });
        } else {
            // --- 单班级模式（保持原有逻辑） ---
            var studentsData = students;
            var dataRows = studentsData.map(function (s, idx) {
                var gradeName = '', className = '';
                if (s.classId) {
                    var cObj = classes.filter(function(c){return c.id===s.classId;})[0];
                    if (cObj) {
                        className = cObj.name || '';
                        var gObj = grades.filter(function(g){return g.id===cObj.gradeId;})[0];
                        if (gObj) gradeName = gObj.name || '';
                    }
                }
                return makeRow({
                    children: [
                        cell(idx + 1), cell(s.studentNo || '-'), cell(s.name || '-'), cell(s.gender || '-'),
                        cell(s.nativePlace || '-'), cell(s.ethnicity || '-'), cell(s.birthday || '-'),
                        cell(s.address || '-'), cell(s.guardianName || '-'), cell(s.guardianPhone || '-'),
                        cell(s.enrollDate || '-'),
                        cell(gradeName || '-'), cell(className || '-'),
                        cell(s.boarder === '1' || s.boarder === '4' ? '住校' : (s.boarder === '0' || s.boarder === '3' ? '走读' : '-')),
                        cell(((s.remark || '') + ((global.SJ && global.SJ.MoveNote && global.SJ.MoveNote.text(s)) ? '（' + global.SJ.MoveNote.text(s) + '）' : '')) || '-')
                    ]
                });
            });
            if (dataRows.length === 0) {
                dataRows.push(makeRow({ children: [cell('（暂无学生数据）', { columnSpan: 15 })] }));
            }

            var summaryRows = makeSummaryRows(studentsData);
            var tbl = new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                borders: allBorders(),
                rows: [headerRow].concat(dataRows).concat(summaryRows)
            });

            var title = titleParagraph((classInfo.gradeName || '') + (classInfo.name || '') + ' 学生名册', 32);
            var subPara = new Paragraph({
                alignment: D('AlignmentType').CENTER,
                spacing: { after: 200 },
                children: [new TextRunWrap({ text: '制表单位：' + SJ.SCHOOL.nameCN, font: FONT, size: 20, color: '888888' })]
            });

            sectionChildren.push(title, subPara, tbl);
        }

        // 页脚
        sectionChildren.push(normalParagraph(' '), normalParagraph('制表日期：' + formatDateCN() + '      制表人：管理员'));

        var doc = new Document({
            sections: [{
                properties: {
                    page: {
                        size: { orientation: PageOrientation.LANDSCAPE },
                        margin: { top: convertInchesToTwip(0.6), bottom: convertInchesToTwip(0.6), left: convertInchesToTwip(0.6), right: convertInchesToTwip(0.6) }
                    }
                },
                children: sectionChildren
            }]
        });

        if (!fileName) {
            var body;
            if (isGrouped) {
                body = '学生名册';
                fileName = buildDocName([currentTermName(), currentDept(), body, '分组导出']);
            } else {
                body = ((classInfo.gradeName || '') + (classInfo.name || '班级') + '_学生名册');
                fileName = buildDocName([currentTermName(), currentDept(), body, '导出']);
            }
        }
        return Packer.toBlob(doc).then(function (blob) {
            return global.SJ.FileSaver.save(blob, fileName);
        }).catch(function (e) {
            console.error('[WordExport] 生成班级汇总docx失败:', e);
            return false;
        });
    }

    // 当前学期名（导出文件名用）
    function currentTermName() {
        return (global.SJ && global.SJ.Utils && typeof global.SJ.Utils.getCurrentTerm === 'function')
            ? global.SJ.Utils.getCurrentTerm() : '';
    }
    // 当前页面所属部门名（左侧导航栏分组，如"教务处"）
    function currentDept() {
        // Layout 由 layout.js 挂在 window.Layout 上（兼容 SJ.Layout）
        var LayoutApi = (global.SJ && global.SJ.Layout) || global.Layout;
        return (LayoutApi && typeof LayoutApi.getCurrentDept === 'function')
            ? LayoutApi.getCurrentDept() : '';
    }
    /**
     * 统一生成 docx 文件名：{学期}_{部门}_{主体}_{类型}.docx
     * 空段自动省略；末尾的“导出”统一移除
     */
    function buildDocName(parts) {
        var base = parts.filter(function (p) { return p != null && p !== ''; }).join('_');
        base = base.replace(/_?导出\s*$/, '').replace(/_+$/, '');
        return base + '.docx';
    }
    function formatDateCN(dateStr) {
        if (dateStr == null) {
            // 无参数：取当天日期
            var d = new Date();
            return d.getFullYear() + '年' + pad2(d.getMonth() + 1) + '月' + pad2(d.getDate()) + '日';
        }
        // 兼容带参数调用
        if (!dateStr) return '-';
        var str = String(dateStr).trim();
        var cnMatch = str.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日?$/);
        if (cnMatch) return cnMatch[1] + '年' + pad2(parseInt(cnMatch[2], 10)) + '月' + pad2(parseInt(cnMatch[3], 10)) + '日';
        var match = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
        if (match) {
            return match[1] + '年' + pad2(parseInt(match[2], 10)) + '月' + pad2(parseInt(match[3], 10)) + '日';
        }
        return str;
    }

    global.WordExport = {
        docx: ensureLib(),
        exportStudentProfile: exportStudentProfile,
        exportTeacherProfile: exportTeacherProfile,
        exportClassSummary: exportClassSummary
    };

})(window);