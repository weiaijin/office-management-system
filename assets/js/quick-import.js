/**
 * ===================================================================
 * quick-import.js  顶栏「数据导入」弹窗的即点即导
 * ===================================================================
 * 拆成多页之后，弹窗里的「导入」不能再像旧单文件版那样跳 hash 再点页面按钮，
 * 也不能靠导航后自动点（浏览器不给没有用户手势的 File input 弹框）。
 * 做法：点「导入」时在当前页同步弹出文件选择框（保住用户手势）→
 *       解析 Excel → 直接写库（学生/教职工/课程安排/班主任）→ 关闭弹窗时重载一次。
 *
 * 依赖：common.js、excel-export.js、xlsx。工作台等页面没有引 Excel 组件，
 *       所以这里按需懒加载（点「导入」先同步弹文件框，脚本在选文件期间后台加载完）。
 * ===================================================================
 */
(function (global) {
    'use strict';

    var SJ = global.SJ;
    if (!SJ) return;

    // 模块键 → 名称（仅用于校验与提示，不再跳页）
    var PAGES = {
        student: 'roster.html?type=student&focusImport=1',
        teacher: 'roster.html?type=teacher&focusImport=1',
        headteacher: 'head-teacher-management.html?focusImport=1',
        course: 'course-management.html?focusImport=1'
    };

    function rootPrefix() {
        return /\/pages\//.test(location.pathname) ? '../' : '';
    }
    function libReady() {
        return !!(global.XLSX && global.ExcelExport && SJ.Utils && SJ.Dao);
    }

    function loadScript(src) {
        return new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            s.src = src;
            s.onload = function () { resolve(); };
            s.onerror = function () { reject(new Error('加载失败：' + src.split('/').pop())); };
            document.head.appendChild(s);
        });
    }

    // 导入引擎（batch-import.js）里已有学生/教职工/课程的表头映射与写库实现，直接复用
    var enginePromise = null;
    function ensureEngine() {
        if (global.BatchImport && global.BatchImport._parse) return Promise.resolve(global.BatchImport);
        if (enginePromise) return enginePromise;
        enginePromise = new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            s.src = rootPrefix() + 'assets/js/batch-import.js';
            s.onload = function () {
                if (global.BatchImport && global.BatchImport._parse) resolve(global.BatchImport);
                else reject(new Error('导入引擎未就绪'));
            };
            s.onerror = function () { reject(new Error('导入引擎加载失败')); };
            document.head.appendChild(s);
        });
        enginePromise.catch(function () { enginePromise = null; });
        return enginePromise;
    }

    // 一次性备齐 XLSX + ExcelExport + 导入引擎（缺哪个补哪个，已加载的跳过）
    var libsPromise = null;
    function ensureLibs() {
        if (libReady() && global.BatchImport && global.BatchImport._parse) return Promise.resolve(global.BatchImport);
        if (libsPromise) return libsPromise;
        libsPromise = Promise.resolve()
            .then(function () { return global.XLSX ? null : loadScript(rootPrefix() + 'assets/lib/xlsx.bundle.js'); })
            .then(function () { return global.ExcelExport ? null : loadScript(rootPrefix() + 'assets/js/excel-export.js'); })
            .then(ensureEngine);
        libsPromise.catch(function () { libsPromise = null; });
        return libsPromise;
    }
    // 进页面就预热，等用户点「数据导入」时基本已就绪
    try { ensureLibs().catch(function () { }); } catch (e) { }

    function termOf(file, meta) {
        var m = String((file && file.name) || '').match(/(\d{4}-\d{4})\s*(?:学年(?:度)?)?\s*(第一学期|第二学期)/);
        return (m ? m[1] + m[2] : '') || (meta && meta.term) || SJ.Utils.getCurrentTerm() || SJ.Utils.defaultTerm();
    }

    function toast(msg, type) {
        try { if (SJ.Utils.toast) SJ.Utils.toast(msg, type || 'info'); } catch (e) { }
    }

    function fail(msg) {
        try { SJ.Utils.alert(msg, 'error'); } catch (e) { }
    }

    function esc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    /* 导入前统一确认：走 common.js 的 importConfirm（标题 + 数据摘要 + 提醒 + 取消/确定），
       用户在弹窗里点「确定导入」才真正写库；没有该组件时退化为直接执行。 */
    function confirmImport(opts) {
        if (SJ.Utils && typeof SJ.Utils.importConfirm === 'function') return SJ.Utils.importConfirm(opts);
        if (opts && typeof opts.onConfirm === 'function') { try { opts.onConfirm(); } catch (e) { } }
    }

    var KIND_LABEL = { student: '学生名册', teacher: '教职工名册', headteacher: '班主任管理', course: '课程表' };

    var input = null;
    /**
     * pick(kind, done)  —— 必须由点击事件同步调用，否则文件框弹不出来
     * kind: student | teacher | course | headteacher
     */
    function pick(kind, done) {
        if (!PAGES[kind]) return;
        // 关键：文件框必须在点击事件里同步弹（脚本没加载完也先弹），
        // 解析放到选完文件之后，那时 Excel 组件已经就绪。
        try { ensureLibs().catch(function () { }); } catch (e) { }
        if (!input) {
            input = document.createElement('input');
            input.type = 'file';
            input.accept = '.xlsx,.xls,.csv';
            input.style.display = 'none';
            document.body.appendChild(input);
        }
        input.onchange = function () {
            var f = this.files && this.files[0];
            this.value = '';
            if (f) run(kind, f, done);
        };
        input.click();
    }

    // 课程表：主系统导出的班级课表是多 Sheet 网格版式，先交给网格导入器识别；
    // 识别不出来（本系统扁平模板）再走原来的 BI._parse 流程。
    // 网格导入器（timetable-grid-import.js）不是每页都引，缺失时按需懒加载：
    // 这样从工作台、通知页等页面点「课程表 · 导入」也能识别主系统导出的网格课表。
    var gridPromise = null;
    function ensureGrid() {
        if (global.SJ && global.SJ.TimetableGridImport) return Promise.resolve(global.SJ.TimetableGridImport);
        if (gridPromise) return gridPromise;
        gridPromise = ensureLibs()
            .then(function () { return loadScript(rootPrefix() + 'assets/js/timetable-grid-import.js'); })
            .then(function () { return (global.SJ && global.SJ.TimetableGridImport) || null; })
            .catch(function () { gridPromise = null; return null; });
        return gridPromise;
    }

    function run(kind, file, done) {
        if (kind === 'course') {
            return ensureGrid().then(function (grid) {
                if (!grid) return runFlat(kind, file, done);
                grid.patch();
                return grid.readFile(file).then(function (wb) {
                    if (!grid.isGrid(wb)) return runFlat(kind, file, done);
                    return grid.importWorkbook(wb, {
                        fileName: file.name,
                        onDone: function () { if (typeof done === 'function') done(); }
                    });
                }).catch(function () { return runFlat(kind, file, done); });
            });
        }
        return runFlat(kind, file, done);
    }

    function runFlat(kind, file, done) {
        toast('正在读取 ' + file.name + '…');
        ensureLibs().then(function (BI) {
            if (kind === 'headteacher') { importHeadTeachers(file, done); return; }
            var map = kind === 'student' ? BI._maps.STUDENT : (kind === 'teacher' ? 'teacher' : BI._maps.COURSE);
            // 先把工作簿读一遍：① 剔掉明细表再交给名册解析（否则明细表会被当成名册行）
            //                     ② 明细表留着自己解析还原
            return readWorkbook(file).then(function (wb) {
                var rosterFile = stripDetailSheets(wb, file);
                return BI._parse(rosterFile, map).then(function (res) {
                    if (res.error) { fail(res.error); return; }
                    var rows = res.rows || [];
                    if (!rows.length) { fail('文件里没有解析到有效数据，请确认表头与导入模板一致'); return; }
                    var errs = BI._planRowErrors(kind, rows);
                    if (errs.length) {
                        fail('导入已取消：文件里有 ' + errs.length + ' 处必填项缺失\n' + errs.slice(0, 8).join('\n')
                            + (errs.length > 8 ? '\n…' : '') + '\n\n请修正后重新导入。');
                        return;
                    }
                    var term = resolveTerm(termOf(file, res.meta));
                    /* 先试算（dry=true 只算不写）：把「新增多少、跳过多少、哪些行有问题」算出来，
                       连同文件名与学期一起放进确认弹窗；用户点「确定导入」才真正写库。
                       这样从数据导入弹窗点「导入」不会选完文件就直接改数据。 */
                    var dry = runCommit(kind, BI, rows, term, true);
                    var summary = '文件：' + esc(file.name) + '<br>学期：' + esc(term) +
                        '<div style="display:flex;flex-wrap:wrap;justify-content:center;gap:6px 20px;margin-top:10px;font-size:14px;">' +
                        '<span>待新增 <b style="color:var(--ds-ok,#237804);font-size:17px;">' + (dry.added || 0) + '</b> 条</span>' +
                        '<span>重复跳过 <b style="color:var(--ds-warn,#ad6800);font-size:17px;">' + (dry.skipped || 0) + '</b> 条</span>' +
                        '<span>文件共 <b>' + rows.length + '</b> 行</span></div>' +
                        '<div style="margin-top:8px;color:var(--ds-text-3,#8a8f99);font-size:12px;">确认后写入上方学期；重复数据不会重复添加。</div>';
                    confirmImport({
                        title: '导入预览 · ' + (KIND_LABEL[kind] || '数据'),
                        summary: summary,
                        warnings: (dry.errors || []).slice(0, 20),
                        okText: dry.added ? '确定导入' : '确定',
                        onConfirm: function () {
                            if (!dry.added) return { message: '没有需要写入的新数据，本次未改动。', type: 'warning' };
                            var rep = runCommit(kind, BI, rows, term, false);
                            var msg = '新增 ' + (rep.added || 0) + ' 条' + (rep.skipped ? '，跳过 ' + rep.skipped + ' 条' : '') + '\n学期：' + term;
                            // 名册写完后，把同一个 Excel 里的明细表（学生学籍详情 / 教师个人简历）也还原进去，
                            // 这样「导出带明细 → 再导入」不会丢明细。失败不影响名册本身。
                            if (kind === 'student') {
                                try {
                                    var d = applyStudentProfiles(wb, term);
                                    if (d && (d.profiles || d.resumes || d.scores)) {
                                        msg += '\n同时还原：' + d.profiles + ' 份明细、' + d.resumes + ' 条在校情况、' + d.scores + ' 条成绩';
                                    }
                                } catch (e) { }
                            } else if (kind === 'teacher') {
                                applyTeacherProfiles(file, term).then(function (d) {
                                    if (d && (d.profiles || d.resumes)) toast('教师简历已还原：' + d.profiles + ' 份、履历 ' + d.resumes + ' 条', 'success');
                                }, function () { });
                            }
                            try { if (typeof done === 'function') done(rep); } catch (e) { }
                            return { message: msg };
                        }
                    });
                });
            });
        }).catch(function (e) {
            fail('导入失败：' + ((e && e.message) || e));
        });
    }

    function runCommit(kind, BI, rows, term, dry) {
        if (kind === 'student') return BI._importStudents(rows, term, dry);
        if (kind === 'teacher') return BI._importTeachers(rows, term, dry);
        return BI._importCourses(rows, term, dry);
    }

    // 明细表的识别口径（与导出模板一致）
    function isDetailSheet(aoa) {
        if (!aoa || !aoa.length) return false;
        var title = String((aoa[0] && aoa[0][0]) || '');
        var second = String((aoa[1] && aoa[1][0]) || '').replace(/\s|\u3000/g, '');
        return title.indexOf('学生学籍详情表') >= 0 || title.indexOf('教师个人简历表') >= 0 || second === '基本信息';
    }

    /** 只保留名册类的表再交给解析器；没有明细表时原样返回，不动原文件 */
    function stripDetailSheets(wb, file) {
        var names = wb.SheetNames || [];
        var keep = [], dropped = 0;
        names.forEach(function (sn) {
            var aoa = global.XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: '' });
            if (isDetailSheet(aoa)) dropped++; else keep.push(sn);
        });
        if (!dropped) return file;
        if (!keep.length) throw new Error('这个文件里只有明细表，没有名册表');
        var nwb = global.XLSX.utils.book_new();
        keep.forEach(function (sn) { global.XLSX.utils.book_append_sheet(nwb, wb.Sheets[sn], sn); });
        var out = global.XLSX.write(nwb, { bookType: 'xlsx', type: 'array' });
        try {
            return new File([out], file.name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        } catch (e) {
            return new File([new Uint8Array(out)], file.name);
        }
    }

    // 学期写法归一：文件标题里的「2026-2027第一学期」要落到系统已有的「2026-2027学年第一学期」上，
    // 否则会凭空多出一个学期、同一个人被导入两遍。
    function resolveTerm(raw) {
        var t = raw || SJ.Utils.getCurrentTerm();
        var list = [];
        try { list = SJ.Utils.listTerms() || []; } catch (e) { }
        for (var i = 0; i < list.length; i++) {
            if (sameTermOf(list[i], t)) return list[i];
        }
        try {
            var cur = SJ.Utils.getCurrentTerm();
            if (cur && sameTermOf(cur, t)) return cur;
        } catch (e) { }
        return t;
    }

    function report(rep, done) {
        var lines = ['学期：' + (rep.term || '-')];
        lines.push('新增 ' + (rep.added || 0) + ' 条' + (rep.skipped ? '，跳过 ' + rep.skipped + ' 条' : ''));
        var d = rep.detail;
        if (d && (d.profiles || d.resumes || d.scores)) {
            var bits = [];
            if (d.profiles) bits.push(d.profiles + ' 份明细');
            if (d.resumes) bits.push(d.resumes + ' 条履历');
            if (d.scores) bits.push(d.scores + ' 条成绩');
            lines.push('同时还原：' + bits.join('、'));
        }
        if (rep.errors && rep.errors.length) lines.push(rep.errors.slice(0, 6).join('\n'));
        try { SJ.Utils.alert('导入完成\n' + lines.join('\n'), 'success'); } catch (e) { }
        try { if (done) done(rep); } catch (e) { }
    }

    /* ========== 班主任分配表：班级 → 班主任（页面里那套匹配规则的公共版） ========== */
    function importHeadTeachers(file, done) {
        var term = termOf(file, null);
        var reader = new FileReader();
        reader.onload = function (e) {
            var wb, data;
            try {
                wb = global.XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
                data = global.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
            } catch (err) {
                fail('读取失败：' + ((err && err.message) || err));
                return;
            }
            if (!data || data.length < 2) { fail('Excel 无有效数据'); return; }

            // 自动定位表头行（跳过顶部标题行）
            var headerIdx = 0;
            for (var hi = 0; hi < Math.min(5, data.length); hi++) {
                if (data[hi] && data[hi].some(function (c) { return /班级/.test(String(c || '')); })) { headerIdx = hi; break; }
            }
            var header = data[headerIdx] || [];
            var idx = { className: -1, headTeacher: -1, grade: -1 };
            header.forEach(function (h, i) {
                var s = String(h).replace(/[\(（].*[\)）]/g, '').replace(/\s/g, '');
                if (s === '班级' || s === '班级名') idx.className = i;
                if (s === '班主任' || s === '班主任姓名') idx.headTeacher = i;
                if (s === '年级' || s === '年级名') idx.grade = i;
            });
            if (idx.className < 0 || idx.headTeacher < 0) { fail('Excel 缺少「班级」或「班主任」列'); return; }

            var allClasses = SJ.Dao.list(SJ.KEYS.CLASSES) || [];
            var grades = SJ.Dao.list(SJ.KEYS.GRADES) || [];
            var teachers = SJ.Dao.listByTerm(SJ.KEYS.TEACHERS, term) || [];
            var gradeMap = {};
            grades.forEach(function (g) { gradeMap[g.id] = g.name; });

            function sameTerm(v) { try { return !v || SJ.Utils.sameTerm(v, term); } catch (e) { return !v || v === term; } }
            var termClasses = allClasses.filter(function (c) { return sameTerm(c && c.term); });

            // 班级名可能跨年级重复（各年级都有「3班」）：优先按「年级+班级」复合匹配，
            // 无年级信息时只在班级名全校唯一时按名字匹配，避免同名错配
            var comboMap = {}, nameCount = {};
            termClasses.forEach(function (c) {
                comboMap[(gradeMap[c.gradeId] || '') + '|' + (c.name || '')] = c;
                nameCount[c.name || ''] = (nameCount[c.name || ''] || 0) + 1;
            });
            var uniqueNameMap = {};
            termClasses.forEach(function (c) { if (nameCount[c.name || ''] === 1) uniqueNameMap[c.name || ''] = c; });

            var matched = 0, errors = [], pending = [];
            for (var r = headerIdx + 1; r < data.length; r++) {
                var row = data[r]; if (!row) continue;
                var cn = String(row[idx.className] || '').trim();
                var ht = String(row[idx.headTeacher] || '').trim();
                var gn = idx.grade >= 0 ? String(row[idx.grade] || '').trim() : '';
                if (!cn) continue;
                var c = (gn && comboMap[gn + '|' + cn]) || uniqueNameMap[cn] || null;
                if (!c) { errors.push('第' + (r + 1) + '行：找不到班级「' + (gn ? gn + '/' : '') + cn + '」'); continue; }
                var t = ht ? teachers.filter(function (x) { return x.name === ht; })[0] : null;
                if (ht && !t) { errors.push('第' + (r + 1) + '行：班主任「' + ht + '」不在教师名册'); continue; }
                pending.push({ cls: c, ht: ht, t: t });
                matched++;
            }
            if (!pending.length) {
                fail('没有可写入的行' + (errors.length ? '\n' + errors.slice(0, 6).join('\n') : ''));
                return;
            }
            var htSummary = '文件：' + esc(file.name) + '<br>学期：' + esc(term) +
                '<div style="display:flex;flex-wrap:wrap;justify-content:center;gap:6px 20px;margin-top:10px;font-size:14px;">' +
                '<span>将设置 <b style="color:var(--ds-ok,#237804);font-size:17px;">' + matched + '</b> 个班级的班主任</span>' +
                (errors.length ? '<span>未匹配 <b style="color:var(--ds-warn,#ad6800);font-size:17px;">' + errors.length + '</b> 行</span>' : '') +
                '</div><div style="margin-top:8px;color:var(--ds-text-3,#8a8f99);font-size:12px;">确认后覆盖这些班级原有的班主任设置。</div>';
            confirmImport({
                title: '导入预览 · 班主任管理',
                summary: htSummary,
                warnings: errors.slice(0, 20),
                okText: '确定导入',
                onConfirm: function () {
                    pending.forEach(function (p) {
                        p.cls.headTeacher = p.ht;
                        p.cls.headTeacherId = p.t ? p.t.id : '';
                    });
                    SJ.Dao.save(SJ.KEYS.CLASSES, allClasses);
                    try { if (typeof done === 'function') done({ module: 'headteacher', term: term, added: matched, skipped: 0, errors: errors }); } catch (e) { }
                    return { message: '已设置 ' + matched + ' 个班级的班主任' };
                }
            });
        };
        reader.onerror = function () { fail('文件读取失败'); };
        reader.readAsArrayBuffer(file);
    }

    /* ===================================================================
     * 明细还原：主系统的导出是「名册 + 明细」，导入也要能把明细一起吃回去
     *   学生：第 2 张起是「学生学籍详情表」（基本信息 / 成绩记录 / 在校情况）
     *   教职工：第 2 张起是「教师个人简历表」（学历学位 / 岗位 / 履历 / 照片）
     * 名册本身仍由 batch-import 写，这里只补明细字段与履历、成绩。
     * =================================================================== */
    function readWorkbook(file) {
        return new Promise(function (resolve, reject) {
            var r = new FileReader();
            r.onload = function (e) {
                try { resolve(global.XLSX.read(new Uint8Array(e.target.result), { type: 'array' })); }
                catch (err) { reject(err); }
            };
            r.onerror = function () { reject(new Error('文件读取失败')); };
            r.readAsArrayBuffer(file);
        });
    }

    function cellText(v) {
        if (v === null || v === undefined) return '';
        if (typeof v === 'number') {
            // Excel 日期序列号（1900 起）→ yyyy-mm-dd
            if (v > 20000 && v < 90000) {
                var ms = Math.round((v - 25569) * 86400000);
                var dt = new Date(ms);
                if (!isNaN(dt.getTime())) {
                    return dt.getUTCFullYear() + '-' + ('0' + (dt.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + dt.getUTCDate()).slice(-2);
                }
            }
            return String(v);
        }
        return String(v).trim();
    }

    function boarderCode(text) {
        var s = String(text || '');
        if (/住校\+胶农|住校和胶农/.test(s)) return '4';
        if (/走读\+胶农|走读和胶农/.test(s)) return '3';
        if (/胶农/.test(s)) return '2';
        if (/住校/.test(s)) return '1';
        if (/走读/.test(s)) return '0';
        return '';
    }

    // 学期写法可能不一致（「2026-2027第一学期」vs「2026-2027学年第一学期」），统一补「学年」后比较
    function normTerm(t) { return String(t || '').trim().replace(/^(\d{4}-\d{4})(?!学年)/, '$1学年'); }
    function sameTermOf(a, b) { return !a || !b || normTerm(a) === normTerm(b); }

    /** 解析所有「学生学籍详情表」 */
    function parseStudentProfiles(wb) {
        var out = [];
        (wb.SheetNames || []).forEach(function (sn) {
            var aoa = global.XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: '' });
            if (!aoa || aoa.length < 8) return;
            var title = String((aoa[0] && aoa[0][0]) || '');
            var second = String((aoa[1] && aoa[1][0]) || '').replace(/\s|\u3000/g, '');
            if (title.indexOf('学生学籍详情表') < 0 && second !== '基本信息') return;

            function g(rowNo, colNo) {
                var row = aoa[rowNo - 1] || [];
                return cellText(row[colNo - 1]);
            }
            var name = g(3, 4);
            if (!name) return;

            var fields = {
                studentNo: g(3, 2), gender: g(3, 6),
                nativePlace: g(4, 2), ethnicity: g(4, 4), birthday: g(4, 6),
                address: g(5, 2), guardianName: g(5, 6),
                guardianPhone: g(6, 2), enrollDate: g(6, 4), className: g(6, 6),
                boarder: boarderCode(g(7, 2)), remark: g(7, 4)
            };

            // 分段：成绩记录 / 在校情况
            var sec = { score: -1, life: -1 };
            for (var i = 0; i < aoa.length; i++) {
                var head = String(((aoa[i] || [])[0]) || '').replace(/\s|\u3000/g, '');
                if (head === '成绩记录') sec.score = i;
                else if (head === '在校情况') { sec.life = i; break; }
            }
            var scores = [], lifeLines = [];
            if (sec.score > 0) {
                // 成绩记录：标题下一行是表头，再往下是数据，遇到空行/下一段即止
                for (var r = sec.score + 2; r < aoa.length; r++) {
                    var row = aoa[r] || [];
                    if (!String((row[0] || '')).trim() && !String((row[1] || '')).trim()) break;
                    var subject = cellText(row[1]), raw = cellText(row[2]);
                    var scoreNum = parseFloat(raw);
                    if (!subject || isNaN(scoreNum)) continue;
                    scores.push({
                        subject: subject,
                        score: scoreNum,
                        examType: cellText(row[4]) || cellText(row[5]),
                        examDate: cellText(row[6])
                    });
                }
            }
            var life = sec.life > 0 ? sec.life : sec.score;
            if (life > 0) {
                for (var k = life + 1; k < aoa.length; k++) {
                    var lrow = aoa[k] || [];
                    var txt = cellText(lrow[1]);
                    if (!txt && !String((lrow[0] || '')).trim()) break;
                    if (txt) lifeLines.push(txt);
                }
            }
            out.push({ name: name, fields: fields, scores: scores, lifeLines: lifeLines });
        });
        return out;
    }

    /** 学生明细落库：按学籍号 > 唯一姓名 匹配本批次学生 */
    function applyStudentProfiles(wb, term) {
        var profiles = parseStudentProfiles(wb);
        if (!profiles.length) return { profiles: 0, resumes: 0, scores: 0 };

        // 注意：Dao.list 每次都是重新解析出来的新对象，改完必须把同一个数组存回去
        var allStudents = SJ.Dao.list(SJ.KEYS.STUDENTS) || [];
        var students = allStudents.filter(function (s) { return s && sameTermOf(s.term, term); });
        var byNo = {}, byName = {};
        students.forEach(function (s) {
            var no = String(s.studentNo || '').trim();
            if (no) byNo[no] = s;
            var nm = String(s.name || '').trim();
            if (nm) (byName[nm] = byName[nm] || []).push(s);
        });

        var resumes = SJ.Dao.list(SJ.KEYS.RESUMES) || [];
        var scores = SJ.Dao.list(SJ.KEYS.SCORES) || [];
        var resumeKeys = {}, scoreKeys = {};
        resumes.forEach(function (r) { resumeKeys[(r.ownerId || '') + '|' + (r.type || '') + '|' + (r.remark || '')] = true; });
        scores.forEach(function (sc) {
            scoreKeys[(sc.studentId || '') + '|' + (sc.subject || '') + '|' + (sc.examType || '') + '|' + (sc.examDate || '') + '|' + (sc.score === '' ? '' : sc.score)] = true;
        });

        var stuChanged = false, resumeAdded = 0, scoreAdded = 0, applied = 0;
        profiles.forEach(function (p) {
            var rec = (p.fields.studentNo && byNo[p.fields.studentNo]) || null;
            if (!rec) {
                var hits = byName[p.name] || [];
                if (hits.length === 1) rec = hits[0];
            }
            if (!rec) return;
            applied++;

            Object.keys(p.fields).forEach(function (k) {
                if (k === 'className') return;
                var v = p.fields[k];
                if (v !== '' && v !== undefined && v !== null) { rec[k] = v; stuChanged = true; }
            });

            (p.lifeLines || []).forEach(function (txt) {
                var key = rec.id + '|在校情况|' + txt;
                if (resumeKeys[key]) return;
                resumeKeys[key] = true;
                resumes.push({
                    id: SJ.Utils.genId('RS'), ownerType: 'student', ownerId: rec.id,
                    type: '在校情况', title: '', org: '', remark: txt,
                    startDate: '', endDate: '', createTime: SJ.Utils.today(), term: term
                });
                resumeAdded++;
            });

            (p.scores || []).forEach(function (sc) {
                var key = rec.id + '|' + sc.subject + '|' + sc.examType + '|' + sc.examDate + '|' + sc.score;
                if (scoreKeys[key]) return;
                scoreKeys[key] = true;
                scores.push({
                    id: SJ.Utils.genId('SC'), studentId: rec.id, subject: sc.subject, score: sc.score,
                    examType: sc.examType, examName: sc.examType, examDate: sc.examDate, term: term
                });
                scoreAdded++;
            });
        });

        if (stuChanged) SJ.Dao.save(SJ.KEYS.STUDENTS, allStudents);
        if (resumeAdded) SJ.Dao.save(SJ.KEYS.RESUMES, resumes);
        if (scoreAdded) SJ.Dao.save(SJ.KEYS.SCORES, scores);
        return { profiles: applied, resumes: resumeAdded, scores: scoreAdded };
    }

    /** 教职工明细落库：复用 ExcelExport.readTeacherProfiles（含简历照片） */
    function applyTeacherProfiles(file, term) {
        if (!global.ExcelExport || typeof global.ExcelExport.readTeacherProfiles !== 'function') {
            return Promise.resolve(null);
        }
        return new Promise(function (resolve) {
            global.ExcelExport.readTeacherProfiles(file, function (err, list) {
                if (err || !list || !list.length) { resolve(null); return; }
                resolve(mergeTeacherProfiles(list, term));
            });
        });
    }

    function mergeTeacherProfiles(profileList, term) {
        var all = SJ.Dao.list(SJ.KEYS.TEACHERS) || [];
        var byNo = {}, byName = {};
        all.forEach(function (t) {
            if (!sameTermOf(t.term, term)) return;
            var no = String(t.teacherNo || '').trim();
            if (no) byNo[no] = t;
            var nm = String(t.name || '').trim();
            if (nm) (byName[nm] = byName[nm] || []).push(t);
        });

        var resumes = SJ.Dao.list(SJ.KEYS.RESUMES) || [];
        var resumeKeys = {};
        function rKey(ownerId, r) {
            return [ownerId, r.type || '', r.title || '', r.org || '', r.startDate || '', r.endDate || '',
                r.certificate || '', r.level || '', r.awardDate || ''].join('|');
        }
        resumes.forEach(function (r) { if (r.ownerType === 'teacher') resumeKeys[rKey(r.ownerId, r)] = true; });

        var tChanged = false, resumeAdded = 0, applied = 0;
        profileList.forEach(function (p) {
            var rec = null;
            var no = String(p.teacherNo || '').trim();
            if (no && byNo[no]) rec = byNo[no];
            if (!rec) {
                var hits = byName[String(p.name || '').trim()] || [];
                if (hits.length === 1) rec = hits[0];
            }
            if (!rec) return;
            applied++;

            Object.keys(p.fields || {}).forEach(function (k) {
                if (p.fields[k]) { rec[k] = p.fields[k]; tChanged = true; }
            });
            if (rec.phone) {
                var parts = String(rec.phone).split('/');
                rec.phone = parts.shift().trim();
                rec.phone2 = parts.join('/').trim();
            }
            if (p.fields && p.fields.highestEducation) rec.education = p.fields.highestEducation;
            if (p.fields && p.fields.highestDegree) rec.degree = p.fields.highestDegree;
            if (p.fields && p.fields.teachingSubject) rec.subject = p.fields.teachingSubject;
            if (p.fields && p.fields.appointmentDate) rec.appointmentDate = p.fields.appointmentDate;
            if (p.photo) { rec.photo = p.photo; tChanged = true; }

            (p.resumes || []).forEach(function (item) {
                var key = rKey(rec.id, item);
                if (resumeKeys[key]) return;
                resumeKeys[key] = true;
                resumes.push({
                    id: SJ.Utils.genId('RS'), ownerType: 'teacher', ownerId: rec.id,
                    type: item.type, title: item.title || '', org: item.org || '', remark: item.remark || '',
                    startDate: item.startDate || '', endDate: item.endDate || '',
                    certificate: item.certificate || '', level: item.level || '', awardDate: item.awardDate || '',
                    createTime: SJ.Utils.today(), term: term
                });
                resumeAdded++;
            });
        });

        if (tChanged) SJ.Dao.save(SJ.KEYS.TEACHERS, all);
        if (resumeAdded) SJ.Dao.save(SJ.KEYS.RESUMES, resumes);
        return { profiles: applied, resumes: resumeAdded, scores: 0 };
    }


    global.SJ.QuickImport = { pick: pick, _run: run, _importHeadTeachers: importHeadTeachers, _parseStudentProfiles: parseStudentProfiles };

})(window);
