/**
 * ===================================================================
 * batch-import.js  全系统批量导入中心
 * ===================================================================
 * 功能：
 *   1. 一次选择多个 Excel 文件，或直接选择整个文件夹
 *   2. 根据文件名 + 表头自动识别文件所属模块（学生名册 / 教职工名册 / 课程安排 等）
 *   3. 学生名册、教职工名册、课程安排 支持直接写入系统，按学期隔离、自动去重
 *   4. 其余已识别的模块给出「前往对应页面导入」入口，并自动切换好学期
 *
 * 依赖：common.js、excel-export.js（页面需先引入）
 * ===================================================================
 */
(function (global) {
    'use strict';

    var SJ = global.SJ;
    if (!SJ) return;
    var U = SJ.Utils;
    var KEYS = SJ.KEYS;
    var $ = global.jQuery;

    /* ================= 模块识别表 ================= */

    // auto: 是否支持批量导入直接写库；page: 对应导入页面；order: 导入顺序（先人员，后课程）
    var MODULES = [
        { key: 'student',     label: '学生名册',            page: 'roster.html',                     auto: true,  order: 1 },
        { key: 'teacher',     label: '教职工名册',          page: 'roster.html?type=teacher',        auto: true,  order: 2 },
        { key: 'fee',         label: '学杂费管理',          page: 'fee-management.html',             auto: false },
        { key: 'mealFee',     label: '伙食费收缴',          page: 'meal-fee-management.html',        auto: false },
        { key: 'mealFinance', label: '伙食费收支',          page: 'meal-finance-management.html',    auto: false },
        { key: 'incomeExpense', label: '收支账记录',        page: 'income-expense-ledger.html',      auto: false },
        { key: 'payroll',     label: '工资表',              page: 'payroll-management.html',         auto: false },
        { key: 'finLedger',   label: '台账管理',            page: 'finance-ledger.html',             auto: false },
        { key: 'headteacher', label: '班主任管理',          page: 'head-teacher-management.html',    auto: false },
        { key: 'attendance',  label: '办公室考勤',          page: 'teacher-attendance.html',         auto: false }
    ];
    var MODULE_MAP = {};
    MODULES.forEach(function (m) { MODULE_MAP[m.key] = m; });

    // 文件名关键字 → 模块（仅用于识别，不代表能自动写库）
    var FILE_RULES = [
        [/伙食费收支|收支明细/, 'mealFinance'],
        [/伙食费收缴|伙食费/, 'mealFee'],
        [/学杂费|收费/, 'fee'],
        [/收支账|收支/, 'incomeExpense'],
        [/工资|绩效|津贴/, 'payroll'],
        [/台账/, 'finLedger'],
        [/班主任/, 'headteacher'],
        [/考勤|出勤/, 'attendance']
    ];

    // 表头关键字（用于识别表头行）
    var HEADER_WORD = /^(序号|编号|学籍号|学号|姓名|学生姓名|性别|出生日期|籍贯|民族|住校情况|住校|住宿情况|户口所在地|家庭住址|家庭地址|监护人姓名|监护人|监护人电话|联系电话|入学时间|所属年级|年级|所属班级|班级|班主任|类型|备注|工号|教师工号|教师姓名|教师|身份证号|身份证|学历|职称|职务|岗位职务|部门|所属部门|入职日期|电话2|学科|科目|学期|学年学期|考试名称|考试类型|考试日期|成绩|分数|金额|收费项目|月份|床位|床号|宿舍|规格|尺码|商品|图书|资产|收入|支出|合计)$/;

    // 学生导入表头映射（与名册页一致：备注列只用于识别退学，不覆盖「类型」）
    var STUDENT_MAP = {
        '学籍号': 'studentNo', '学号': 'studentNo', '姓名': 'name', '性别': 'gender',
        '出生日期': 'birthday',
        '籍贯': 'nativePlace', '民族': 'ethnicity',
        '住校情况': 'boarder', '住校': 'boarder', '住宿情况': 'boarder',
        '户口所在地': 'householdAddress', '家庭住址': 'address', '家庭地址': 'address',
        '监护人姓名': 'guardianName', '监护人': 'guardianName',
        '监护人电话': 'guardianPhone', '联系电话': 'guardianPhone',
        '入学时间': 'enrollDate', '所属年级': 'gradeName', '年级': 'gradeName',
        '所属班级': 'className', '班级': 'className',
        '班主任': 'headTeacher', '类型': 'remark',
        '备注': '_rawNote'
    };

    // 课程导入表头映射
    var COURSE_MAP = {
        '序号': 'seq',
        '学期': 'term', '学年学期': 'term',
        '教师工号': 'teacherNo', '工号': 'teacherNo',
        '教师姓名': 'teacherName', '教师': 'teacherName', '姓名': 'teacherName',
        '年级': 'gradeName', '所属年级': 'gradeName',
        '班级': 'className', '所属班级': 'className',
        '学科': 'subjectName', '科目': 'subjectName',
        '备注': 'note', '课时备注': 'note'
    };

    /* ================= 基础工具 ================= */

    function trim(v) {
        return v === null || v === undefined ? '' : String(v).replace(/\u3000/g, ' ').trim();
    }
    function pad2(n) {
        return n < 10 ? ('0' + n) : ('' + n);
    }
    // 用于名称/学科等比较：去掉空格与常见括号
    function normName(v) {
        return trim(v).replace(/\s|\u3000|（|）|\(|\)/g, '');
    }
    function esc(v) {
        return SJ.Utils.escape(v === null || v === undefined ? '' : String(v));
    }
    function fmtDate(val) {
        if (!val && val !== 0) return '';
        if (typeof val === 'number') {
            var d = new Date(Math.round((val - 25569) * 86400 * 1000));
            return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
        }
        var str = trim(val);
        var cn = str.match(/(\d{4})年(\d{1,2})月(\d{1,2})日?/);
        if (cn) return cn[1] + '-' + pad2(parseInt(cn[2], 10)) + '-' + pad2(cn[3] ? parseInt(cn[3], 10) : 1);
        var om = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
        if (om) return om[1] + '-' + pad2(parseInt(om[2], 10)) + '-' + pad2(parseInt(om[3], 10));
        return str;
    }
    function parseDateStr(str) {
        if (!str) return null;
        var s = String(str).trim();
        var cn = s.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日/);
        if (cn) return new Date(parseInt(cn[1], 10), parseInt(cn[2], 10) - 1, parseInt(cn[3], 10));
        var parts = s.split(/[-/.]/);
        if (parts.length === 3 && parts[0].length === 4) {
            return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        }
        var d = new Date(s);
        return isNaN(d.getTime()) ? null : d;
    }
    // 住宿情况：0走读/1住校/2胶农/3走读+胶农/4住校+胶农
    function boarderStore(v) {
        v = trim(v);
        var map = { '住校': '1', '走读': '0', '胶农': '2', '走读+胶农': '3', '住校+胶农': '4' };
        return (map[v] !== undefined) ? map[v] : v;
    }
    function boarderFromType(typeText) {
        var t = trim(typeText);
        if (/住校\s*$/.test(t)) return '1';
        if (/走读\s*$/.test(t)) return '0';
        return '';
    }
    // 拆出文本末尾的状态标记（（退学）/（离职）等）
    function parseTag(raw, tag) {
        var t = trim(raw);
        var wrapped = '（' + tag + '）';
        if (t.length >= wrapped.length && t.slice(-wrapped.length) === wrapped) {
            return { text: trim(t.slice(0, -wrapped.length)), flag: true };
        }
        if (t === tag) return { text: '', flag: true };
        if (t.length > tag.length && t.slice(-tag.length) === tag) {
            var prev = t.charAt(t.length - tag.length - 1);
            if (' 　,，、;；/\\·-'.indexOf(prev) >= 0) {
                return { text: trim(t.slice(0, -tag.length)), flag: true };
            }
        }
        return { text: t, flag: false };
    }
    function studentDropout(typeRaw, noteRaw) {
        var pi = parseTag(typeRaw, '退学');
        var note = trim(noteRaw);
        return { remark: pi.text, dropout: pi.flag || note.indexOf('退学') >= 0 };
    }
    function teacherResign(raw) {
        var pi = parseTag(raw, '离职');
        if (pi.flag) return { remark: pi.text, resign: true };
        return { remark: pi.text, resign: pi.text.indexOf('离职') >= 0 };
    }

    /* ================= 文件识别 ================= */

    function detectByHeaders(headers) {
        var H = headers.map(normName);
        function has(re) { return H.some(function (h) { return re.test(h); }); }

        // 成绩/收费/宿舍等「含学籍号+姓名」的业务表，不能误判为学生名册
        var businessLike = has(/^成绩$|^分数$|^总分$|^平均分$|^名次$|^等级$|^科目$|^考试|^金额$|^缴费|^应收|^实收|^宿舍$|^床位$|^床号$|^尺码$|^商品$/);

        // 学生名册：学籍号/学号 + 姓名 + （年级和班级都有，或有监护人/住址/住校等名册字段）
        if (!businessLike && has(/^学籍号$|^学号$/) && has(/^姓名$|^学生姓名$/)
            && ((has(/^所属年级$|^年级$/) && has(/^所属班级$|^班级$/))
                || has(/^监护人姓名$|^监护人$|^家庭住址$|^住校情况$|^住校$/))) {
            return 'student';
        }
        // 教职工名册：姓名 + 工号/身份证号
        if (has(/^姓名$/) && has(/^工号$|^身份证号$|^身份证$/) && !has(/^学籍号$|^学号$/)) {
            return 'teacher';
        }
        // 课程安排：学科/科目 + 年级 + 班级 + 教师
        if (has(/^学科$|^科目$/) && has(/年级/) && has(/^班级$/)
            && has(/^教师$|^教师姓名$|^教师工号$|^工号$/)) {
            return 'course';
        }
        return null;
    }

    function detectByFileName(name) {
        // 支持自动入库的三类优先按文件名兜底（表头识别失败时才走到这里）
        if (/学生名册|学生花名册|学籍名册|学籍/.test(name) && !/成绩/.test(name)) return 'student';
        if (/教职工名册|教职工|教师名册/.test(name) && !/考核|成绩/.test(name)) return 'teacher';
        if (/课程安排|任课安排|授课安排|课程表/.test(name)) return 'course';
        for (var i = 0; i < FILE_RULES.length; i++) {
            if (FILE_RULES[i][0].test(name)) return FILE_RULES[i][1];
        }
        return null;
    }

    // 读取工作簿的前几行：收集表头文本 + 标题中的学期
    function readHeaders(file) {
        return new Promise(function (resolve) {
            var XLSX = global.ExcelExport && global.ExcelExport.XLSX;
            if (!XLSX) { resolve({ texts: [], term: '' }); return; }
            var reader = new FileReader();
            reader.onload = function (e) {
                try {
                    var wb = XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
                    var texts = [], term = '';
                    wb.SheetNames.slice(0, 3).forEach(function (sn) {
                        var ws = wb.Sheets[sn];
                        if (!ws) return;
                        var aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
                        if (!term) {
                            for (var ti = 0; ti < Math.min(aoa.length, 8) && !term; ti++) {
                                var row = aoa[ti] || [];
                                for (var tj = 0; tj < row.length; tj++) {
                                    var cell = String(row[tj] === null || row[tj] === undefined ? '' : row[tj]);
                                    var hit = cell.match(/(\d{4}-\d{4})\s*(?:学年(?:度)?)?\s*(第一学期|第二学期)/);
                                    if (hit) { term = hit[1] + hit[2]; break; }
                                }
                            }
                        }
                        // 在前 15 行中找命中最多的表头行
                        var bestIdx = -1, bestHits = 0;
                        for (var i = 0; i < Math.min(aoa.length, 15); i++) {
                            var hits = 0;
                            (aoa[i] || []).forEach(function (c) {
                                var t = normName(c);
                                if (t && HEADER_WORD.test(t)) hits++;
                            });
                            if (hits >= 2 && hits > bestHits) { bestIdx = i; bestHits = hits; }
                        }
                        if (bestIdx >= 0) {
                            (aoa[bestIdx] || []).forEach(function (c) {
                                var t = trim(c);
                                if (t) texts.push(t);
                            });
                        }
                    });
                    resolve({ texts: texts, term: term });
                } catch (err) {
                    resolve({ texts: [], term: '', error: String((err && err.message) || err) });
                }
            };
            reader.onerror = function () { resolve({ texts: [], term: '', error: '读取文件失败' }); };
            reader.readAsArrayBuffer(file);
        });
    }

    function termFromFileName(name) {
        var m = String(name || '').match(/(\d{4}-\d{4})\s*(?:学年(?:度)?)?\s*(第一学期|第二学期)/);
        return m ? (m[1] + m[2]) : '';
    }

    function parseExcel(file, map) {
        return new Promise(function (resolve) {
            if (!global.ExcelExport || typeof global.ExcelExport.importExcel !== 'function') {
                resolve({ error: 'Excel 组件未加载，请刷新页面后重试' });
                return;
            }
            global.ExcelExport.importExcel(file, function (err, rows, meta) {
                resolve({ error: err || '', rows: rows || [], meta: meta || {} });
            }, map);
        });
    }

    /* ================= 直接写库：学生 ================= */

    function importStudents(rows, term, dry) {
        var rep = { module: 'student', term: term, total: rows.length, added: 0, skipped: 0, errors: [] };
        if (!dry && typeof SJ.ensureDefaultGrades === 'function') SJ.ensureDefaultGrades(term);

        var grades = SJ.Dao.listByTerm(KEYS.GRADES, term) || [];
        var classes = SJ.Dao.listByTerm(KEYS.CLASSES, term) || [];
        var all = SJ.Dao.list(KEYS.STUDENTS) || [];
        var termStudents = all.filter(function (s) { return s.term === term; });

        var gradeByName = {};
        grades.forEach(function (g) { gradeByName[normName(g.name)] = g; });
        var classIndex = {};
        function ck(gid, cn) { return gid + '|' + normName(cn); }
        classes.forEach(function (c) { classIndex[ck(c.gradeId, c.name)] = c; });

        var existNos = {}, existNameClass = {}, batchNos = {}, batchNameClass = {};
        termStudents.forEach(function (s) {
            var no = trim(s.studentNo);
            if (no) existNos[no] = true;
            existNameClass[trim(s.name) + '|' + (s.gradeId || '') + '|' + (s.classId || '')] = true;
        });

        var maxSeq = 0;
        all.forEach(function (s) {
            var m = /^L\d{8}(\d+)$/.exec(trim(s.studentNo));
            if (m) maxSeq = Math.max(maxSeq, parseInt(m[1], 10) || 0);
        });

        var toAdd = [];
        var baseTime = Date.now();

        rows.forEach(function (r, idx) {
            var line = r.__rowNum || (idx + 2);
            var name = trim(r.name);
            if (!name) { rep.skipped++; rep.errors.push('第' + line + '行：姓名为空，已跳过'); return; }

            var gradeName = trim(r.gradeName);
            var className = trim(r.className);
            if (!gradeName && className) {
                var gm = className.match(/^(.+?年级)(.+)$/);
                if (gm) { gradeName = gm[1]; className = gm[2]; }
            }
            if (!gradeName) { rep.skipped++; rep.errors.push('第' + line + '行：年级信息缺失，已跳过'); return; }
            if (!className) { rep.skipped++; rep.errors.push('第' + line + '行：班级信息缺失，已跳过'); return; }

            var grade = gradeByName[normName(gradeName)];
            if (!grade) {
                rep.skipped++;
                rep.errors.push('第' + line + '行：年级「' + gradeName + '」不存在，已跳过');
                return;
            }
            var classObj = classIndex[ck(grade.id, className)] || classIndex[ck(grade.id, normName(className) + '班')];
            if (!classObj) {
                classObj = {
                    id: U.genId('C'), gradeId: grade.id, name: className,
                    headTeacher: trim(r.headTeacher), createTime: SJ.SCHOOL_START_DATE, term: term
                };
                classes.push(classObj);
                classIndex[ck(grade.id, classObj.name)] = classObj;
            } else if (trim(r.headTeacher) && !classObj.headTeacher) {
                classObj.headTeacher = trim(r.headTeacher);
            }

            var classId = classObj.id;
            var excelNo = trim(r.studentNo);
            if (excelNo && existNos[excelNo]) {
                rep.skipped++;
                rep.errors.push('第' + line + '行：学籍号 ' + excelNo + ' 在当前学期已存在（' + name + '），已跳过');
                return;
            }
            var nameKey = name + '|' + grade.id + '|' + classId;
            if (existNameClass[nameKey] || batchNameClass[nameKey]) {
                rep.skipped++;
                rep.errors.push('第' + line + '行：当前学期「' + name + '」在 ' + gradeName + className + ' 已存在，已跳过');
                return;
            }

            var finalNo = excelNo;
            if (!finalNo) {
                finalNo = U.findExistingStudentNo({
                    name: name,
                    gender: trim(r.gender) || '男',
                    birthday: fmtDate(r.birthday),
                    enrollDate: fmtDate(r.enrollDate) || '',
                    nativePlace: U.normalizeNativePlace(r.nativePlace) || '',
                    ethnicity: trim(r.ethnicity) || '',
                    guardianName: trim(r.guardianName) || ''
                }) || '';
            }
            if (!finalNo) {
                var enrollDate = fmtDate(r.enrollDate) || U.today();
                var d = parseDateStr(enrollDate) || new Date();
                maxSeq += 1;
                finalNo = 'L' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + pad2(maxSeq);
            } else {
                var sn = /^L\d{8}(\d+)$/.exec(finalNo);
                if (sn) maxSeq = Math.max(maxSeq, parseInt(sn[1], 10) || 0);
            }

            if (existNos[finalNo] || batchNos[finalNo]) {
                rep.skipped++;
                rep.errors.push('第' + line + '行：学籍号 ' + finalNo + ' 重复，已跳过');
                return;
            }

            var pi = studentDropout(r.remark, r._rawNote);
            var boarder = boarderStore(trim(r.boarder)) || boarderFromType(pi.remark);

            existNos[finalNo] = true;
            batchNos[finalNo] = true;
            batchNameClass[nameKey] = true;

            toAdd.push({
                id: U.genId('S'),
                studentNo: finalNo,
                name: name,
                gender: trim(r.gender) || '男',
                birthday: fmtDate(r.birthday),
                nativePlace: U.normalizeNativePlace(r.nativePlace),
                ethnicity: trim(r.ethnicity),
                boarder: boarder,
                householdAddress: trim(r.householdAddress),
                address: trim(r.address),
                guardianName: trim(r.guardianName),
                guardianPhone: trim(r.guardianPhone),
                enrollDate: fmtDate(r.enrollDate) || U.today(),
                remark: pi.remark,
                dropout: pi.dropout,
                dropoutDate: pi.dropout ? U.today() : '',
                gradeId: grade.id,
                classId: classId,
                createTime: baseTime + idx,
                term: term
            });
            rep.added++;
        });

        if (!dry && toAdd.length) SJ.Dao.save(KEYS.STUDENTS, all.concat(toAdd));
        if (!dry && (toAdd.length || classes.length)) {
            var otherClasses = SJ.Dao.list(KEYS.CLASSES).filter(function (c) { return c.term !== term; });
            SJ.Dao.save(KEYS.CLASSES, otherClasses.concat(classes));
            if (typeof SJ.cleanupOrphanedClasses === 'function') SJ.cleanupOrphanedClasses(term);
        }
        return rep;
    }

    /* ================= 直接写库：教职工 ================= */

    function importTeachers(rows, term, dry) {
        var rep = { module: 'teacher', term: term, total: rows.length, added: 0, skipped: 0, errors: [] };
        var all = SJ.Dao.list(KEYS.TEACHERS) || [];
        var termTeachers = all.filter(function (t) { return t.term === term; });

        var existNos = {}, existIdCards = {}, existIdent = {}, existNameGender = {};
        termTeachers.forEach(function (t) {
            var no = trim(t.teacherNo); if (no) existNos[no] = true;
            var idc = trim(t.idCard); if (idc) existIdCards[idc] = true;
            var nm = trim(t.name), gd = trim(t.gender), bd = trim(t.birthday);
            if (nm && gd && bd) existIdent[nm + '|' + gd + '|' + bd] = true;
            if (nm && gd) {
                var nk = nm + '|' + gd;
                existNameGender[nk] = (existNameGender[nk] || 0) + 1;
            }
        });

        var maxSeq = 0;
        all.forEach(function (t) {
            var m = /^R\d{8}(\d+)$/.exec(trim(t.teacherNo));
            if (m) maxSeq = Math.max(maxSeq, parseInt(m[1], 10) || 0);
        });

        var toAdd = [], batchNos = {}, batchIdent = {}, batchNameGender = {};
        var baseTime = Date.now();

        rows.forEach(function (r, idx) {
            var line = r.__rowNum || (idx + 2);
            var name = trim(r.name);
            if (!name) { rep.skipped++; rep.errors.push('第' + line + '行：姓名为空，已跳过'); return; }

            var gender = trim(r.gender) || '男';
            var birthday = fmtDate(r.birthday);
            var excelNo = trim(r.teacherNo);
            var idCard = trim(r.idCard);
            var identKey = name + '|' + gender + '|' + birthday;
            var ngKey = name + '|' + gender;

            if (excelNo && existNos[excelNo]) {
                rep.skipped++;
                rep.errors.push('第' + line + '行：工号 ' + excelNo + ' 在当前学期已存在（' + name + '），已跳过');
                return;
            }
            if (idCard && existIdCards[idCard]) {
                rep.skipped++;
                rep.errors.push('第' + line + '行：身份证号已存在（' + name + '），已跳过');
                return;
            }
            if (birthday && (existIdent[identKey] || batchIdent[identKey])) {
                rep.skipped++;
                rep.errors.push('第' + line + '行：当前学期已存在「' + name + ' / ' + gender + ' / ' + birthday + '」，已跳过');
                return;
            }
            if (!birthday && (existNameGender[ngKey] || 0) >= 1) {
                rep.skipped++;
                rep.errors.push('第' + line + '行：当前学期「' + name + '（' + gender + '）」已存在，已跳过');
                return;
            }
            if (batchNameGender[ngKey]) {
                rep.skipped++;
                rep.errors.push('第' + line + '行：本批次中「' + name + '（' + gender + '）」重复，已跳过');
                return;
            }

            var finalNo = excelNo;
            if (!finalNo) {
                finalNo = U.findExistingTeacherNo({
                    name: name, gender: gender, birthday: birthday,
                    hireDate: fmtDate(r.hireDate) || '',
                    nativePlace: U.normalizeNativePlace(r.nativePlace) || '',
                    ethnicity: trim(r.ethnicity) || '',
                    idCard: idCard
                }) || '';
            }
            if (!finalNo) {
                var hireDate = fmtDate(r.hireDate) || U.today();
                var hp = hireDate.split('-');
                var ymd;
                if (hp.length === 3) {
                    ymd = hp[0] + pad2(parseInt(hp[1], 10)) + pad2(parseInt(hp[2], 10));
                } else {
                    var d = new Date(hireDate);
                    if (isNaN(d.getTime())) d = new Date();
                    ymd = d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
                }
                maxSeq += 1;
                finalNo = 'R' + ymd + pad2(maxSeq);
            } else {
                var tn = /^R\d{8}(\d+)$/.exec(finalNo);
                if (tn) maxSeq = Math.max(maxSeq, parseInt(tn[1], 10) || 0);
            }

            if (existNos[finalNo] || batchNos[finalNo]) {
                rep.skipped++;
                rep.errors.push('第' + line + '行：工号 ' + finalNo + ' 重复，已跳过');
                return;
            }

            var resignInfo = teacherResign(r.remark);

            existNos[finalNo] = true;
            batchNos[finalNo] = true;
            if (idCard) existIdCards[idCard] = true;
            if (birthday) batchIdent[identKey] = true;
            batchNameGender[ngKey] = true;

            toAdd.push({
                id: U.genId('T'),
                teacherNo: finalNo,
                name: name,
                gender: gender,
                idCard: idCard,
                nativePlace: U.normalizeNativePlace(r.nativePlace),
                ethnicity: trim(r.ethnicity),
                education: trim(r.education),
                birthday: birthday,
                address: trim(r.address),
                position: trim(r.position),
                phone: trim(r.phone),
                phone2: trim(r.phone2),
                hireDate: fmtDate(r.hireDate) || U.today(),
                department: trim(r.department),
                remark: resignInfo.remark,
                resign: resignInfo.resign,
                resignDate: resignInfo.resign ? U.today() : '',
                createTime: baseTime + idx,
                term: term
            });
            rep.added++;
        });

        if (!dry && toAdd.length) SJ.Dao.save(KEYS.TEACHERS, all.concat(toAdd));
        return rep;
    }

    /* ================= 直接写库：课程安排 ================= */

    function importCourses(rows, defaultTerm, dry) {
        var rep = { module: 'course', term: defaultTerm, total: rows.length, added: 0, skipped: 0, errors: [], termCounts: {} };
        var all = SJ.Dao.list(KEYS.COURSES) || [];
        var subjects = SJ.Dao.list(KEYS.SUBJECTS) || [];
        var exists = {};
        all.forEach(function (c) {
            exists[(c.term || '') + '||' + c.teacherId + '||' + c.gradeId + '||' + c.classId + '||' + c.subjectId] = true;
        });

        var ctxCache = {};
        function getCtx(term) {
            if (!ctxCache[term]) {
                ctxCache[term] = {
                    teachers: SJ.Dao.listByTerm(KEYS.TEACHERS, term) || [],
                    grades: SJ.Dao.listByTerm(KEYS.GRADES, term) || [],
                    classes: SJ.Dao.listByTerm(KEYS.CLASSES, term) || []
                };
            }
            return ctxCache[term];
        }

        rows.forEach(function (row, idx) {
            var line = row.__rowNum || (idx + 2);
            var term = trim(row.term) || defaultTerm;
            var ctx = getCtx(term);

            var tNo = trim(row.teacherNo);
            var tName = normName(row.teacherName);
            var teacher = null;
            if (tNo) {
                teacher = ctx.teachers.filter(function (x) { return trim(x.teacherNo) === tNo; })[0] || null;
            }
            if (!teacher && tName) {
                var cands = ctx.teachers.filter(function (x) { return normName(x.name) === tName; });
                if (cands.length > 1) {
                    rep.errors.push('第' + line + '行：教师「' + trim(row.teacherName) + '」有多位同名，请填写教师工号');
                    return;
                }
                teacher = cands[0] || null;
            }
            if (!teacher) {
                rep.errors.push('第' + line + '行：学期「' + term + '」中找不到教师「' + (tNo || trim(row.teacherName)) + '」');
                return;
            }

            var gradeName = normName(row.gradeName);
            var className = normName(row.className);
            var grade = null, klass = null;
            if (gradeName) grade = ctx.grades.filter(function (g) { return normName(g.name) === gradeName; })[0] || null;
            if (!grade && className) {
                var gm = className.match(/^(.+?年级)(.+)$/);
                if (gm) {
                    grade = ctx.grades.filter(function (g) { return normName(g.name) === normName(gm[1]); })[0] || null;
                    if (grade) className = gm[2];
                }
            }
            if (!grade) {
                rep.errors.push('第' + line + '行：找不到年级「' + (trim(row.gradeName) || trim(row.className)) + '」');
                return;
            }
            if (className.indexOf(normName(grade.name)) === 0) className = className.substring(normName(grade.name).length);
            klass = ctx.classes.filter(function (c) { return c.gradeId === grade.id && normName(c.name) === className; })[0] || null;
            if (!klass && className) {
                klass = ctx.classes.filter(function (c) { return c.gradeId === grade.id && normName(c.name) === className + '班'; })[0] || null;
            }
            if (!klass) {
                rep.errors.push('第' + line + '行：年级「' + grade.name + '」下找不到班级「' + trim(row.className) + '」');
                return;
            }

            var subjName = normName(row.subjectName);
            var subject = subjects.filter(function (s) { return normName(s.name) === subjName; })[0] || null;
            if (!subject) {
                rep.errors.push('第' + line + '行：找不到学科「' + trim(row.subjectName) + '」，请先到「学科管理」添加');
                return;
            }

            var key = term + '||' + teacher.id + '||' + grade.id + '||' + klass.id + '||' + subject.id;
            if (exists[key]) { rep.skipped++; return; }
            exists[key] = true;

            all.push({
                id: U.genId('CS'),
                term: term,
                teacherId: teacher.id,
                gradeId: grade.id,
                classId: klass.id,
                subjectId: subject.id,
                note: trim(row.note),
                createTime: U.today()
            });
            rep.added++;
            rep.termCounts[term] = (rep.termCounts[term] || 0) + 1;
        });

        if (!dry && rep.added > 0) SJ.Dao.save(KEYS.COURSES, all);
        return rep;
    }

    /* ================= 导入中心 UI ================= */

    var entries = [];
    var busy = false;

    function readyEntries() {
        return entries.filter(function (e) { return e.status === 'ready' && e.module && MODULE_MAP[e.module].auto; });
    }

    function statusText(e) {
        if (e.status === 'scanning') return '<span class="text-muted">识别中…</span>';
        if (e.status === 'ready') {
            if (e.module && MODULE_MAP[e.module].auto && e.plan && e.plan.errors && e.plan.errors.length) {
                return '<span class="text-danger">有 ' + e.plan.errors.length + ' 处错误</span>';
            }
            return e.module && MODULE_MAP[e.module].auto
                ? '<span class="text-success">可自动导入</span>'
                : '<span class="text-warning">需到页面导入</span>';
        }
        if (e.status === 'importing') return '<span class="text-primary">正在导入…</span>';
        if (e.status === 'done') return '<span class="text-success">已完成</span>';
        if (e.status === 'error') return '<span class="text-danger">读取失败</span>';
        if (e.status === 'unknown') return '<span class="text-danger">未识别</span>';
        return '';
    }

    function renderList() {
        var $wrap = $('#biListWrap');
        if (!$wrap.length) return;
        if (!entries.length) {
            $wrap.html('<div class="text-muted small" style="padding:18px 0;">尚未选择文件。可直接选择多个 Excel，或选择整个文件夹。</div>');
            $('#biStartBtn').prop('disabled', true);
            return;
        }
        var rowsHtml = entries.map(function (e, i) {
            var mod = e.module ? MODULE_MAP[e.module] : null;
            var label = mod ? mod.label : (e.status === 'scanning' ? '识别中' : '未识别');
            var action = '';
            if (e.status === 'ready') {
                if (mod && mod.auto && e.plan && e.plan.errors && e.plan.errors.length) {
                    action = '<span class="text-danger" title="文件有错误，请先修正后重新导入">⛔ 存在错误，将不写入</span>';
                } else if (mod && mod.auto) action = '直接导入';
                else if (mod) action = '<a href="#" class="bi-goto" data-idx="' + i + '">前往「' + esc(mod.label) + '」页面导入</a>';
            }
            if (e.status === 'done' && e.rep) {
                action = '新增 ' + e.rep.added + ' 条' + (e.rep.skipped ? '，跳过 ' + e.rep.skipped + ' 条' : '');
            }
            if (e.status === 'error' || e.status === 'unknown') action = '<span class="text-muted">' + esc(e.reason || '') + '</span>';
            return '<tr data-idx="' + i + '">' +
                '<td style="max-width:260px;word-break:break-all;">' + esc(e.name) + '</td>' +
                '<td>' + esc(label) + '</td>' +
                '<td>' + (e.term ? esc(e.term) : '-') + '</td>' +
                '<td>' + (e.rowCount === null || e.rowCount === undefined ? '-' : e.rowCount) + '</td>' +
                '<td>' + statusText(e) + '</td>' +
                '<td>' + action + '</td>' +
                '<td><button type="button" class="btn btn-link btn-sm text-danger bi-remove" data-idx="' + i + '" style="padding:0;">移除</button></td>' +
                '</tr>';
        }).join('');
        $wrap.html(
            '<div class="table-responsive" style="max-height:420px;overflow:auto;">' +
            '<table class="table table-sm table-hover" style="font-size:13px;margin-bottom:0;">' +
            '<thead style="position:sticky;top:0;background:#f5f7fa;z-index:1;">' +
            '<tr><th>文件名</th><th>识别为</th><th>学期</th><th>数据行</th><th>状态</th><th>处理方式</th><th></th></tr>' +
            '</thead><tbody>' + rowsHtml + '</tbody></table></div>'
        );
        $('#biStartBtn').prop('disabled', busy || readyEntries().length === 0);
    }

    function addFiles(fileList) {
        var files = Array.prototype.slice.call(fileList || []);
        var skipped = 0;
        files.forEach(function (f) {
            if (!/\.(xlsx|xls|csv)$/i.test(f.name) || /^~\$/i.test(f.name)) { skipped++; return; }
            var dup = entries.some(function (e) { return e.name === f.name && e.size === f.size; });
            if (dup) return;
            entries.push({
                file: f, name: f.name, size: f.size,
                status: 'scanning', module: null, term: '', rowCount: null,
                rows: null, reason: ''
            });
        });
        if (skipped > 0) {
            $('#biProgress').text('已忽略 ' + skipped + ' 个非 Excel 文件');
        }
        renderList();
        scanNext();
    }

    function scanNext() {
        var next = entries.filter(function (e) { return e.status === 'scanning' && !e.scanning; })[0];
        if (!next) {
            // 还有排队中的文件说明本轮尚未结束，保持 busy 状态
            if (!entries.some(function (e) { return e.status === 'scanning'; })) busy = false;
            renderList();
            return;
        }
        next.scanning = true;
        busy = true;
        $('#biProgress').text('正在识别：' + next.name + '（剩余 ' + entries.filter(function (e) { return e.status === 'scanning'; }).length + ' 个）');
        classifyEntry(next).then(function () {
            next.scanning = false;
            renderList();
            scanNext();
        }, function (err) {
            next.scanning = false;
            next.status = 'error';
            next.reason = String((err && err.message) || err);
            renderList();
            scanNext();
        });
    }

    function classifyEntry(entry) {
        return readHeaders(entry.file).then(function (hdr) {
            var fileTerm = termFromFileName(entry.name);
            var moduleKey = detectByHeaders(hdr.texts) || detectByFileName(entry.name);
            if (!moduleKey) {
                entry.status = 'unknown';
                entry.reason = '未能识别文件类型，请确认表头或文件名';
                return;
            }
            entry.module = moduleKey;
            var mod = MODULE_MAP[moduleKey];

            if (!mod.auto) {
                entry.status = 'ready';
                entry.term = fileTerm || hdr.term || U.getCurrentTerm() || U.defaultTerm();
                return;
            }

            var map = moduleKey === 'student' ? STUDENT_MAP : (moduleKey === 'teacher' ? 'teacher' : COURSE_MAP);
            return parseExcel(entry.file, map).then(function (res) {
                if (res.error) {
                    entry.status = 'error';
                    entry.reason = res.error;
                    return;
                }
                entry.rows = res.rows || [];
                entry.rowCount = entry.rows.length;
                entry.plan = { errors: planRowErrors(moduleKey, entry.rows) };
                entry.term = fileTerm || (res.meta && res.meta.term) || U.getCurrentTerm() || U.defaultTerm();
                entry.status = 'ready';
                if (entry.rowCount === 0) {
                    entry.status = 'error';
                    entry.reason = '未解析到有效数据';
                }
            });
        }).catch(function (err) {
            entry.status = 'error';
            entry.reason = String((err && err.message) || err);
        });
    }

    // 导入前校验：必填字段为空等无法写入的严重问题（不写库，整份文件拦截）
    function planRowErrors(moduleKey, rows) {
        var errs = [];
        (rows || []).forEach(function (r, idx) {
            var line = r.__rowNum || (idx + 2);
            if (moduleKey === 'student') {
                if (!trim(r.name)) errs.push('第' + line + '行：姓名为空');
                var g = trim(r.gradeName), c = trim(r.className);
                if (!g && c) { var gm = c.match(/^(.+?年级)(.+)$/); if (gm) { g = gm[1]; c = gm[2]; } }
                if (!g) errs.push('第' + line + '行：年级为空');
                if (!c) errs.push('第' + line + '行：班级为空');
            } else if (moduleKey === 'teacher') {
                if (!trim(r.name)) errs.push('第' + line + '行：姓名为空');
            } else {
                if (!trim(r.teacherNo) && !trim(r.teacherName)) errs.push('第' + line + '行：教师工号/姓名为空');
                var g2 = trim(r.gradeName), c2 = trim(r.className);
                if (!g2 && c2) { var gm2 = c2.match(/^(.+?年级)(.+)$/); if (gm2) { g2 = gm2[1]; c2 = gm2[2]; } }
                if (!g2) errs.push('第' + line + '行：年级为空');
                if (!c2) errs.push('第' + line + '行：班级为空');
                if (!trim(r.subjectName)) errs.push('第' + line + '行：学科为空');
            }
        });
        return errs;
    }

    function switchTerm(term) {
        if (!term) return;
        if (U.listTerms().indexOf(term) < 0) U.addTerm(term);
        U.setCurrentTerm(term);
        var $sel = $('#globalTermSelect');
        if ($sel.length) $sel.val(term);
    }

    function startImport() {
        var list = readyEntries().sort(function (a, b) {
            return MODULE_MAP[a.module].order - MODULE_MAP[b.module].order;
        });
        if (!list.length) return;
        busy = true;
        renderList();
        $('#biStartBtn').prop('disabled', true);
        $('#biProgress').text('开始导入…');

        var results = [];
        var termStats = {};
        var idx = 0;

        function step() {
            if (idx >= list.length) { finish(); return; }
            var e = list[idx++];
            e.status = 'importing';
            renderList();
            $('#biProgress').text('正在导入：' + e.name);

            // 让界面有机会刷新
            setTimeout(function () {
                var rep;
                try {
                    var planErrs = (e.plan && e.plan.errors) || [];
                    if (planErrs.length) {
                        // 文件存在严重错误：整份文件不写库，仅在结果中明确提示
                        rep = {
                            module: e.module, term: e.term, total: (e.rows || []).length,
                            added: 0, skipped: (e.rows || []).length, blocked: true,
                            errors: ['⛔ 文件有 ' + planErrs.length + ' 处错误，已阻止写入，请修正后重新导入：']
                                .concat(planErrs.slice(0, 20))
                        };
                    } else if (e.module === 'student') rep = importStudents(e.rows, e.term);
                    else if (e.module === 'teacher') rep = importTeachers(e.rows, e.term);
                    else rep = importCourses(e.rows, e.term);
                } catch (err) {
                    rep = { module: e.module, term: e.term, total: (e.rows || []).length, added: 0, skipped: 0, errors: ['导入异常：' + ((err && err.message) || err)] };
                }
                e.rep = rep;
                e.status = 'done';
                results.push({ entry: e, rep: rep });
                // 课程文件可能一行一个学期：按实际写入的学期统计，便于导入后切到正确的学期
                var counts = (rep.termCounts && Object.keys(rep.termCounts).length) ? rep.termCounts : null;
                if (counts) {
                    Object.keys(counts).forEach(function (t) {
                        termStats[t] = (termStats[t] || 0) + counts[t];
                    });
                } else {
                    termStats[e.term] = (termStats[e.term] || 0) + rep.added + rep.skipped;
                }
                renderList();
                step();
            }, 30);
        }

        function finish() {
            var targetTerm = '';
            Object.keys(termStats).forEach(function (t) {
                if (!targetTerm || termStats[t] > termStats[targetTerm]) targetTerm = t;
            });
            if (targetTerm) switchTerm(targetTerm);

            var flush = (SJ.Store && typeof SJ.Store.flush === 'function') ? SJ.Store.flush() : Promise.resolve(true);
            flush.then(function (ok) {
                busy = false;
                $('#biProgress').text('');
                renderList();
                renderResult(results, targetTerm, ok);
            });
        }

        step();
    }

    function renderResult(results, targetTerm, flushOk) {
        var totalAdded = 0, totalSkipped = 0;
        var cards = results.map(function (item) {
            var e = item.entry, rep = item.rep;
            totalAdded += rep.added; totalSkipped += rep.skipped;
            var mod = MODULE_MAP[e.module];
            var errHtml = '';
            if (rep.errors && rep.errors.length) {
                errHtml = '<div class="small" style="margin-top:8px;color:#a8071a;line-height:1.9;">' +
                    rep.errors.slice(0, 10).map(function (x) { return '• ' + esc(x); }).join('<br>') +
                    (rep.errors.length > 10 ? '<br>… 共 ' + rep.errors.length + ' 条' : '') + '</div>';
            }
            return '<div style="border:1px solid #e8e8e8;border-radius:8px;padding:12px 14px;margin-bottom:8px;">' +
                '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;">' +
                  '<b style="font-size:13px;">' + esc(e.name) + '</b>' +
                  '<span class="small text-muted">' + esc(mod.label) + ' · ' + esc(rep.term) + '</span>' +
                '</div>' +
                '<div class="small" style="margin-top:6px;">' +
                  (rep.blocked
                    ? '<b style="color:#a8071a;">⛔ 文件有错误，未写入任何数据</b>，共 ' + rep.total + ' 行'
                    : '新增 <b style="color:#389e0d;">' + rep.added + '</b> 条' +
                      (rep.skipped ? '，跳过 <b style="color:#d46b08;">' + rep.skipped + '</b> 条' : '') +
                      '，共 ' + rep.total + ' 行') +
                '</div>' + errHtml +
                '</div>';
        }).join('');

        var head = '导入完成：新增 ' + totalAdded + ' 条' + (totalSkipped ? '，跳过 ' + totalSkipped + ' 条' : '') + '。';
        var blockedCnt = results.filter(function (x) { return x.rep.blocked; }).length;
        if (blockedCnt) head += ' 有 ' + blockedCnt + ' 个文件因存在错误未写入（见下方明细）。';
        if (targetTerm) head += ' 已自动切换到学期「' + targetTerm + '」。';
        if (flushOk === false) head += ' ⚠ 数据可能未确认写入本地存储，请尽快到「数据备份」导出备份。';

        var links = results.map(function (item) {
            var mod = MODULE_MAP[item.entry.module];
            return '<button type="button" class="btn btn-outline-primary btn-sm bi-goto" data-idx="' + entries.indexOf(item.entry) + '">前往' + esc(mod.label) + '</button>';
        }).join(' ');

        $('#biResult').html(
            '<div style="border:1px solid #b7eb8f;background:#f6ffed;border-radius:8px;padding:12px 14px;margin-top:14px;">' +
              '<div style="font-size:13px;color:#237804;font-weight:600;">' + esc(head) + '</div>' +
              '<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;">' + links + '</div>' +
            '</div>' +
            '<div style="margin-top:12px;">' + cards + '</div>'
        );
    }

    function goPage(index) {
        var e = entries[index];
        if (!e || !e.module) return;
        var mod = MODULE_MAP[e.module];
        if (e.term) switchTerm(e.term);
        global.location.href = mod.page;
    }

    /* ================= 挂载 ================= */

    function mount(containerSel) {
        var $root = $(containerSel);
        if (!$root.length) return;

        $root.html(
            '<h5>📥 批量导入中心</h5>' +
            '<p class="text-muted small" style="line-height:1.9;">' +
              '一次选择多个 Excel 文件，或直接选择整个文件夹，系统会按「文件名 + 表头」自动识别每个文件属于哪个模块，并按学期隔离导入。<br>' +
              '<span style="color:#389e0d;">可直接入库：学生名册、教职工名册、课程安排。</span>' +
              '<span style="color:#d46b08;">其他类型（成绩、收费、宿舍、台账等）识别后提供对应页面入口，并在打开前自动切换到该文件所属学期。</span><br>' +
              '<span class="text-muted">提示：课程安排文件需要同一学期的教师已在系统中，建议先导入教职工名册。</span>' +
            '</p>' +
            '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;">' +
              '<input type="file" id="biFiles" multiple accept=".xlsx,.xls,.csv" style="display:none;">' +
              '<button type="button" class="btn btn-primary" id="biPickFiles">📂 选择文件（可多选）</button>' +
              '<input type="file" id="biDir" webkitdirectory multiple accept=".xlsx,.xls,.csv" style="display:none;">' +
              '<button type="button" class="btn btn-outline-primary" id="biPickDir">📁 选择整个文件夹</button>' +
              '<button type="button" class="btn btn-outline-secondary" id="biClear">清空列表</button>' +
            '</div>' +
            '<div id="biProgress" class="small text-muted" style="margin-top:8px;min-height:18px;"></div>' +
            '<div id="biListWrap" style="margin-top:10px;"></div>' +
            '<div style="margin-top:12px;display:flex;align-items:center;gap:12px;flex-wrap:wrap;">' +
              '<button type="button" class="btn btn-success" id="biStartBtn" disabled>✅ 开始导入</button>' +
              '<span class="text-muted small">导入前请确认列表中的「识别为」和「学期」是否正确；重复数据会自动跳过。</span>' +
            '</div>' +
            '<div id="biResult"></div>'
        );

        $('#biPickFiles').on('click', function () { $('#biFiles').val(''); $('#biFiles').click(); });
        $('#biPickDir').on('click', function () { $('#biDir').val(''); $('#biDir').click(); });
        $('#biFiles, #biDir').on('change', function () {
            addFiles(this.files);
            this.value = '';
        });
        $('#biClear').on('click', function () {
            if (busy) return;
            entries = [];
            $('#biResult').empty();
            $('#biProgress').text('');
            renderList();
        });
        $('#biListWrap').on('click', '.bi-remove', function () {
            if (busy) return;
            var i = parseInt($(this).attr('data-idx'), 10);
            entries.splice(i, 1);
            renderList();
        });
        $('#biListWrap, #biResult').on('click', '.bi-goto', function (e) {
            e.preventDefault();
            var i = parseInt($(this).attr('data-idx'), 10);
            goPage(i);
        });
        $('#biStartBtn').on('click', function () {
            if (!busy) startImport();
        });

        renderList();
    }

    global.BatchImport = {
        mount: mount,
        /* 子系统「数据导入」弹窗复用：解析、必填校验与表头映射入口 */
        _parse: parseExcel,
        _planRowErrors: planRowErrors,
        _maps: { STUDENT: STUDENT_MAP, COURSE: COURSE_MAP },
        _detectByHeaders: detectByHeaders,
        _detectByFileName: detectByFileName,
        _importStudents: importStudents,
        _importTeachers: importTeachers,
        _importCourses: importCourses
    };

})(window);
