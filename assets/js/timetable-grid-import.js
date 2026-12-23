/**
 * ===================================================================
 * timetable-grid-import.js
 * 主系统「导出Excel（班级课表）」网格文件的解析与导入。
 *
 * 主系统导出格式：每个班级一个工作表；
 *   A=时间，B=节次，C~G=星期一~五，H=任课老师（学科：教师，多行）；
 *   第1行标题，第2行「班级：X / 班主任：Y」，第3~4行两级表头。
 * 子系统原有「课程安排导入」只认扁平清单（教师/年级/班级/学科），
 * 因此主系统导出的课表会被判成「没有解析到有效数据」。
 * 本模块补齐：解析 → 写 SCHEDULE_TIMETABLE → 同步 COURSES / SUBJECTS / TEACHERS。
 * ===================================================================
 */
(function (global) {
    'use strict';

    var SJ = global.SJ;
    if (!SJ || !SJ.Dao) return;
    var U = SJ.Utils || {};

    function XLSXLib() {
        return (global.ExcelExport && global.ExcelExport.XLSX) || global.XLSX || null;
    }
    function trim(v) {
        return v === null || v === undefined ? '' : String(v).replace(/\u3000/g, ' ').trim();
    }
    function norm(v) {
        return trim(v)
            .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '')
            .replace(/[\s\u3000]/g, '')
            .replace(/（[^）]*）/g, '').replace(/\([^)]*\)/g, '');
    }
    function canonTerm(v) {
        return norm(v).replace(/学年度|学年/g, '');
    }
    /**
     * 是否「不带课」——与课程管理页 isNoTeach() 同一口径：
     * noTeach===true 不带课 / false 代课 / 未设置时按职务自动判断（后勤等非任课岗默认不带课）。
     * 不带课的教职工不出现在「授课教师」下拉里，课表导入若识别到他的名字，
     * 必须把开关自动关掉（改为代课），否则课程会显示缺教师。
     */
    function isNoTeachTeacher(t) {
        if (!t) return true;
        if (t.noTeach === true) return true;
        if (t.noTeach === false) return false;
        return U.isTeachingStaff ? !U.isTeachingStaff(t) : false;
    }
    function termFromName(name) {
        var s = String(name || '');
        var m = s.match(/(20\d{2})\s*[-—–~]\s*(20\d{2})\s*学年?\s*(第[一二]学期)/);
        if (m) return m[1] + '-' + m[2] + m[3];
        var m2 = s.match(/(20\d{2})\s*[-—–~]\s*(20\d{2})\s*(第[一二]学期)/);
        if (m2) return m2[1] + '-' + m2[2] + m2[3];
        return '';
    }
    function pickTerm(raw) {
        var list = (U.listTerms && U.listTerms()) || [];
        var want = canonTerm(raw);
        var cur = U.getCurrentTerm && U.getCurrentTerm();
        if (want && cur && canonTerm(cur) === want) return cur;
        if (want) {
            for (var i = 0; i < list.length; i++) {
                if (canonTerm(list[i]) === want) return list[i];
            }
        }
        if (want) return want;
        return U.getCurrentTerm ? U.getCurrentTerm() : (U.defaultTerm ? U.defaultTerm() : '');
    }
    function classNo(v) {
        var s = norm(v);
        var cn = { '一': '1', '二': '2', '三': '3', '四': '4', '五': '5', '六': '6', '七': '7', '八': '8', '九': '9', '十': '10' };
        s = s.replace(/[一二三四五六七八九十]/g, function (ch) { return cn[ch]; });
        var m = s.match(/(\d+)/);
        return m ? String(parseInt(m[1], 10)) : '';
    }
    function periodIndex(label) {
        var n = norm(label);
        if (n === '晨读' || n === '早读') return 0;
        if (n === '晚自习') return 8;
        var m = /^第([一二三四五六七1-7])节$/.exec(n);
        if (!m) return -1;
        var cn = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7 };
        var p = cn[m[1]] || parseInt(m[1], 10);
        return p >= 1 && p <= 7 ? p : -1;
    }

    function readFile(file) {
        return new Promise(function (resolve, reject) {
            var X = XLSXLib();
            if (!X || !X.read) { reject(new Error('Excel 组件未加载')); return; }
            var fr = new FileReader();
            fr.onload = function (e) {
                try {
                    resolve(X.read(new Uint8Array(e.target.result), { type: 'array', cellDates: false }));
                } catch (err) { reject(err); }
            };
            fr.onerror = function () { reject(new Error('读取文件失败')); };
            fr.readAsArrayBuffer(file);
        });
    }

    function sheetAOA(ws) {
        var X = XLSXLib();
        if (!X || !ws) return [];
        try { return X.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false }) || []; }
        catch (e) { return []; }
    }
    function toAOA(wb, sheetName) {
        return sheetAOA(wb.Sheets && wb.Sheets[sheetName]);
    }
    function firstNonEmpty(row) {
        var arr = row || [];
        for (var i = 0; i < arr.length; i++) {
            var v = trim(arr[i]);
            if (v) return v;
        }
        return '';
    }
    function headerIndexes(aoa) {
        var out = [];
        for (var i = 0; i < aoa.length; i++) {
            var row = aoa[i] || [];
            var mon = -1;
            for (var j = 0; j < row.length; j++) {
                if (/^星期一$/.test(norm(row[j]))) { mon = j; break; }
            }
            if (mon >= 0) out.push({ row: i, mon: mon });
        }
        return out;
    }
    function isGrid(wb) {
        if (!wb || !wb.SheetNames) return false;
        for (var i = 0; i < wb.SheetNames.length; i++) {
            var hs = headerIndexes(toAOA(wb, wb.SheetNames[i]));
            if (hs.length) return true;
        }
        return false;
    }

    function parseTeacherMap(text) {
        var map = {};
        String(text || '').split(/\r?\n/).forEach(function (line) {
            var m = /^([^:：]+)[:：]\s*(.+)$/.exec(trim(line));
            if (!m) return;
            var tn = m[2].split(/[\u3001,，]/)[0].trim();
            if (tn) map[norm(m[1])] = tn;
        });
        return map;
    }

    function buildContext(term, report) {
        var grades = (SJ.Dao.listByTerm(SJ.KEYS.GRADES, term) || []).slice();
        // 空库直接导入主系统课表时没有年级/班级：先补齐系统内置年级，再按课表名建班
        if (!grades.length && SJ.ensureDefaultGrades) {
            SJ.ensureDefaultGrades(term);
            grades = (SJ.Dao.listByTerm(SJ.KEYS.GRADES, term) || []).slice();
        }
        var classes = (SJ.Dao.listByTerm(SJ.KEYS.CLASSES, term) || []).slice();
        var teachers = (SJ.Dao.listByTerm(SJ.KEYS.TEACHERS, term) || []).slice();
        var subjects = (SJ.Dao.list(SJ.KEYS.SUBJECTS) || []).slice();
        var gradeNames = grades.map(function (g) { return trim(g.name); }).filter(Boolean)
            .sort(function (a, b) { return b.length - a.length; });
        var byFull = {};
        classes.forEach(function (c) {
            var g = grades.filter(function (x) { return x.id === c.gradeId; })[0];
            var full = (g ? trim(g.name) : '') + trim(c.name);
            byFull[norm(full)] = c;
        });
        var teacherByName = {}, subjectByName = {};
        teachers.forEach(function (t) {
            var k = norm(t.name);
            (teacherByName[k] = teacherByName[k] || []).push(t);
        });
        subjects.forEach(function (s) { if (!subjectByName[norm(s.name)]) subjectByName[norm(s.name)] = s; });
        var now = Date.now();
        var dirty = { grades: false, classes: false, teachers: false, subjects: false };
        var created = { grades: 0, classes: 0, teachers: 0, subjects: 0 };

        function ensureGrade(name) {
            var n = norm(name);
            if (!n) return null;
            var hit = grades.filter(function (g) { return norm(g.name) === n; })[0];
            if (hit) return hit;
            hit = {
                id: U.genId('G'), name: trim(name), term: term, status: '1',
                sort: grades.length + 1, createTime: now
            };
            grades.push(hit); dirty.grades = true; created.grades++;
            return hit;
        }
        function matchClass(text) {
            var n = norm(String(text || '').replace(/课程表.*$/, ''));
            if (!n) return null;
            if (byFull[n]) return byFull[n];
            for (var i = 0; i < gradeNames.length; i++) {
                var gn = norm(gradeNames[i]);
                if (!gn || n.indexOf(gn) !== 0) continue;
                var rest = n.slice(gn.length);
                var grade = grades.filter(function (g) { return norm(g.name) === gn; })[0];
                if (!grade) grade = ensureGrade(gradeNames[i]);
                if (!grade) continue;
                var hit = classes.filter(function (c) {
                    return c.gradeId === grade.id && (norm(c.name) === rest || classNo(c.name) === classNo(rest));
                })[0];
                if (hit) return hit;
                // 系统中还没有这个班：按课表里的班级名建立
                if (rest && classNo(rest)) {
                    hit = {
                        id: U.genId('C'), term: term, gradeId: grade.id,
                        name: /班$/.test(rest) ? rest : rest + '班', createTime: now
                    };
                    classes.push(hit); dirty.classes = true; created.classes++;
                    byFull[norm(trim(grade.name) + trim(hit.name))] = hit;
                    return hit;
                }
            }
            return null;
        }
        function ensureSubject(name) {
            var n = norm(name);
            if (!n) return null;
            if (subjectByName[n]) return subjectByName[n];
            var s = {
                id: U.genId('SUBJ'), name: trim(name), fullScore: 0, enabled: true,
                type: '其他', sort: subjects.length + 1, createTime: now
            };
            subjects.push(s); subjectByName[n] = s; dirty.subjects = true; created.subjects++;
            return s;
        }
        function ensureTeacher(name) {
            var n = norm(name);
            if (!n) return null;
            var arr = teacherByName[n];
            if (arr && arr.length) {
                if (arr.length > 1) report.warnings.push('教师「' + trim(name) + '」有多位同名，取第一条');
                return arr[0];
            }
            var t = {
                id: U.genId('T'), teacherNo: '', name: trim(name), gender: '',
                hireDate: U.today ? U.today() : '', term: term, createTime: now,
                // 课表里出现即代表实际带课，自动补建时直接置为「代课」，避免被判成不带课
                noTeach: false,
                remark: '课表导入自动建立'
            };
            teachers.push(t); teacherByName[n] = [t]; dirty.teachers = true; created.teachers++;
            return t;
        }
        return {
            grades: grades, classes: classes, teachers: teachers, subjects: subjects,
            byFull: byFull, teacherByName: teacherByName, subjectByName: subjectByName,
            matchClass: matchClass, ensureGrade: ensureGrade,
            ensureSubject: ensureSubject, ensureTeacher: ensureTeacher,
            usedTeachers: {},   // 课表中被真正识别到的教师 id（用于自动关闭「不带课」开关）
            dirty: dirty, created: created
        };
    }

    var SKIP_CELLS = { '休息': 1, '课间休息': 1, '午休': 1, '无': 1, '空': 1, '放假': 1 };

    function parseWorkbook(wb, opts) {
        opts = opts || {};
        var term = pickTerm(opts.term || termFromName(opts.fileName) || '');
        var U2 = U;
        if (term === '') term = U2.defaultTerm ? U2.defaultTerm() : '';
        var report = {
            term: term, entries: [], courses: [], reports: [], errors: [], warnings: [],
            touched: {}, byClassSubject: {}
        };
        var ctx = buildContext(term, report);
        var baseTime = Date.now();

        function entry(cls, day, period, subject, teacher, sheet, rowNo) {
            var key = cls.id + '|' + day + '|' + period;
            // 同一格重复（综合表叠块）以先出现的为准
            if (report.entries.some(function (e) { return e.classId === cls.id && e.dayIndex === day && e.periodIndex === period; })) return;
            var subj = ctx.ensureSubject(subject);
            if (!subj) return;
            var tea = teacher ? ctx.ensureTeacher(teacher) : null;
            if (tea) ctx.usedTeachers[tea.id] = 1;   // 课表中识别到的教师：导入时自动关闭「不带课」
            report.entries.push({
                id: U.genId('TT'), term: term, classId: cls.id, gradeId: cls.gradeId || '',
                dayIndex: day, periodIndex: period, subjectId: subj.id,
                teacherId: tea ? tea.id : '', isSelfStudy: false,
                createTime: baseTime + report.entries.length
            });
            report.touched[cls.id] = true;
            var sk = cls.id + '|' + subj.id;
            var st = report.byClassSubject[sk];
            if (!st) {
                st = report.byClassSubject[sk] = {
                    classId: cls.id, gradeId: cls.gradeId || '', subjectId: subj.id,
                    subjectName: subj.name, teacherIds: [], count: 0
                };
            }
            st.count++;
            if (tea && st.teacherIds.indexOf(tea.id) < 0) st.teacherIds.push(tea.id);
        }

        (wb.SheetNames || []).forEach(function (sn) {
            var aoa = toAOA(wb, sn);
            if (!aoa || !aoa.length) {
                report.reports.push({ name: sn, added: 0, skipped: true, reason: '内容为空', errors: [], warnings: [] });
                return;
            }
            var headers = headerIndexes(aoa);
            if (!headers.length) {
                report.reports.push({ name: sn, added: 0, skipped: true, reason: '未找到「星期一」表头', errors: [], warnings: [] });
                return;
            }
            var sheetCls = ctx.matchClass(sn);
            var rep = { name: sn, added: 0, skipped: false, reason: '', errors: [], warnings: [] };
            report.reports.push(rep);
            var curCls = sheetCls;
            var declared = null;
            headers.forEach(function (h, hOrder) {
                var hIdx = h.row;
                // 表头之前的「班级：X」声明行（只在本块范围内找，避免综合表串到上一个班）
                var scanFrom = hOrder ? headers[hOrder - 1].row + 1 : 0;
                for (var k = scanFrom; k < hIdx; k++) {
                    var f = firstNonEmpty(aoa[k]);
                    if (!/^班级[：:]/.test(f)) continue;
                    var decl = f.replace(/^班级[：:]\s*/, '').trim();
                    declared = decl;
                    curCls = ctx.matchClass(decl) || sheetCls;
                }
                if (!curCls) {
                    rep.errors.push('无法确定工作表「' + sn + '」对应的班级（工作表名应为完整班级名，如「一年级1班」）');
                    return;
                }
                if (declared) {
                    var dc = ctx.matchClass(declared);
                    if (!dc) rep.warnings.push('工作表「' + sn + '」第二行班级「' + declared + '」未能匹配，已按工作表名处理');
                    else if (dc.id !== curCls.id) rep.warnings.push('工作表名与第二行班级不一致，已按第二行导入到「' + declared + '」');
                }
                var teacherMap = parseTeacherMap((aoa[hIdx + 1] || [])[7]);
                var end = aoa.length;
                for (var q = hIdx + 1; q < aoa.length; q++) {
                    if (q !== hIdx && headers.some(function (x) { return x.row === q; })) { end = q; break; }
                    var fq = firstNonEmpty(aoa[q]);
                    if (/^班级[：:]/.test(fq)) { end = q; break; }
                    if (q > hIdx + 1 && fq && ctx.matchClass(fq)) { end = q; break; }
                }
                for (var i = hIdx + 1; i < end; i++) {
                    var row = aoa[i] || [];
                    var pIdx = periodIndex(row[1]);
                    if (pIdx < 0) continue; // 课间操 / 午休 / 放学 等休息行
                    var mon = h.mon >= 0 ? h.mon : 2;
                    for (var d = 0; d < 5; d++) {
                        var text = trim(row[mon + d]);
                        if (!text) continue;
                        var lines = text.split(/\r?\n/).map(function (x) { return trim(x); }).filter(Boolean);
                        var sname = (lines[0] || '').replace(/^\u{1F9C7}\s*/u, '').replace(/\s*全校固定\s*$/, '').trim();
                        if (!sname || /^(早读|晨读|晚自习|放学)$/.test(norm(sname)) || SKIP_CELLS[norm(sname)]) continue;
                        var tname = teacherMap[norm(sname)] || (lines[1] || '');
                        var before = report.entries.length;
                        entry(curCls, d, pIdx, sname, tname, sn, i + 1);
                        if (report.entries.length > before) rep.added++;
                    }
                }
                declared = null;
            });
            if (!rep.added && !rep.errors.length) rep.warnings.push('未解析到课程格');
        });

        // 用 SCHEDULE_TIMETABLE 的「班级+学科+教师」汇总同步 COURSES（保留已有配置，只补缺/纠正教师）
        var allCourses = SJ.Dao.list(SJ.KEYS.COURSES) || [];
        var courseAdded = 0, courseUpdated = 0, today = U.today ? U.today() : '';
        var courses = allCourses.filter(function (c) { return !(c.term === term && report.touched[c.classId]); });
        Object.keys(report.byClassSubject).forEach(function (sk) {
            var st = report.byClassSubject[sk];
            var teaId = st.teacherIds[0] || '';
            var dup = courses.filter(function (c) {
                return c.term === term && c.classId === st.classId && c.subjectId === st.subjectId;
            })[0];
            if (dup) {
                if (teaId && dup.teacherId !== teaId) { dup.teacherId = teaId; courseUpdated++; }
                return;
            }
            courses.push({
                id: U.genId('CS'), term: term, teacherId: teaId,
                gradeId: st.gradeId, classId: st.classId, subjectId: st.subjectId,
                note: '课表导入自动建立', createTime: today
            });
            courseAdded++;
        });
        report.courses = courses;
        report.courseAdded = courseAdded;
        report.courseUpdated = courseUpdated;
        // 课表里识别到的教师一律视为"实际带课"：凡是原状态为「不带课」的，
        // 导入时自动把开关关掉（改为代课），否则授课教师下拉里选不到人、课程缺教师。
        report.teachersPromoted = ctx.teachers.filter(function (t) {
            return ctx.usedTeachers[t.id] && isNoTeachTeacher(t);
        }).map(function (t) { return { id: t.id, name: trim(t.name) }; });
        // 以课表为准（反向）：该学期教职工在导入的课表里找不到任课记录，即视为「不带课」。
        // 覆盖保护：只有本次导入覆盖了该学期全部班级时才执行，否则单班导入会把其他班的
        // 老师全部误判成不带课（值周池、授课教师下拉会跟着少人）。
        var touchedCnt = Object.keys(report.touched).length;
        var totalCls = ctx.classes.length;
        report.syncCoverage = {
            touched: touchedCnt, total: totalCls,
            full: totalCls > 0 && touchedCnt >= totalCls
        };
        report.teachersToDisable = report.syncCoverage.full
            ? ctx.teachers.filter(function (t) {
                return !ctx.usedTeachers[t.id] && !isNoTeachTeacher(t);
            }).map(function (t) { return { id: t.id, name: trim(t.name) }; })
            : [];
        report.ctx = ctx;
        return report;
    }

    function importWorkbook(wb, opts) {
        opts = opts || {};
        var rep = parseWorkbook(wb, opts);
        var errs = rep.errors.slice();
        rep.reports.forEach(function (r) {
            (r.errors || []).forEach(function (x) { errs.push('[' + r.name + '] ' + x); });
        });
        var warns = rep.warnings.slice();
        rep.reports.forEach(function (r) {
            (r.warnings || []).forEach(function (x) { warns.push('[' + r.name + '] ' + x); });
        });
        var c = rep.ctx.created;
        if (c.grades || c.classes || c.teachers || c.subjects) {
            warns.push('自动补建：年级 ' + c.grades + ' 个、班级 ' + c.classes + ' 个、教师 ' + c.teachers + ' 人、学科 ' + c.subjects + ' 门');
        }
        var promoted = rep.teachersPromoted || [];
        if (promoted.length) {
            var pNames = promoted.slice(0, 8).map(function (x) { return x.name; }).join('、');
            warns.push('以下 ' + promoted.length + ' 位教师在课表中被识别到，导入后会自动把「不带课」改为「代课」：' +
                pNames + (promoted.length > 8 ? ' 等' : ''));
        }
        var disabled = rep.teachersToDisable || [];
        var cov = rep.syncCoverage || { touched: 0, total: 0, full: false };
        if (disabled.length) {
            var dNames = disabled.slice(0, 10).map(function (x) { return x.name; }).join('、');
            warns.push('以本次课表为准：以下 ' + disabled.length + ' 位教师在本学期课表中没有任课记录，导入后会置为「不带课」：' +
                dNames + (disabled.length > 10 ? ' 等' : ''));
        } else if (!cov.full && cov.total > 0) {
            warns.push('本次只覆盖 ' + cov.touched + '/' + cov.total + ' 个班级，为避免把其他班的任课教师误判成「不带课」，' +
                '未执行「不在课表即不带课」的同步；导入全校课程表时会自动同步。');
        }
        var classCnt = Object.keys(rep.touched).length;
        var termText = U.escape ? U.escape(rep.term) : rep.term;
        var summary = '已解析 <b>' + rep.entries.length + '</b> 节课，涉及 <b>' + classCnt +
            '</b> 个班级（学期：' + termText + '）<br>' +
            '确认后将<b>覆盖这些班级本学期的课表</b>，并按课表补齐「课程安排」（新增 ' + rep.courseAdded +
            ' 条' + (rep.courseUpdated ? '、更新任课教师 ' + rep.courseUpdated + ' 条' : '') + '）。';
        var confirmOpts = {
            title: '导入班级课程表',
            summary: summary,
            errors: errs,
            warnings: warns,
            okText: '确认导入'
        };
        if (errs.length) { delete confirmOpts.onConfirm; }
        else confirmOpts.onConfirm = function () {
            var ctx = rep.ctx, d = ctx.dirty;
            if (d.grades) SJ.Dao.save(SJ.KEYS.GRADES, ctx.grades);
            if (d.classes) SJ.Dao.save(SJ.KEYS.CLASSES, ctx.classes);
            if (d.teachers || promoted.length || disabled.length) {
                // 合并保存：按学期子集直接覆盖会丢掉其他学期的教师记录
                var allT = (SJ.Dao.list(SJ.KEYS.TEACHERS) || []).slice();
                var tById = {};
                allT.forEach(function (t) { if (t && t.id) tById[t.id] = t; });
                ctx.teachers.forEach(function (t) {
                    if (t && t.id && !tById[t.id]) { allT.push(t); tById[t.id] = t; }
                });
                // 课表中识别到的教师：自动关闭「不带课」开关（改为代课），
                // 保证课程管理的授课教师下拉能选到人、课程不显示缺教师
                promoted.forEach(function (p) {
                    var t = tById[p.id];
                    if (t) t.noTeach = false;
                });
                // 以课表为准：本学期课表中没有任课记录的教师，自动置为「不带课」
                disabled.forEach(function (p) {
                    var t = tById[p.id];
                    if (t) t.noTeach = true;
                });
                SJ.Dao.save(SJ.KEYS.TEACHERS, allT);
            }
            if (d.subjects) SJ.Dao.save(SJ.KEYS.SUBJECTS, ctx.subjects);
            var allTT = (SJ.Dao.list(SJ.KEYS.SCHEDULE_TIMETABLE) || []).filter(function (t) {
                return !(t.term === rep.term && rep.touched[t.classId]);
            }).concat(rep.entries);
            SJ.Dao.save(SJ.KEYS.SCHEDULE_TIMETABLE, allTT);
            SJ.Dao.save(SJ.KEYS.COURSES, rep.courses);
            if (SJ.Utils.listTerms && SJ.Utils.listTerms().indexOf(rep.term) < 0) SJ.Utils.addTerm(rep.term);
            if (rep.term && SJ.Utils.setCurrentTerm && rep.term !== SJ.Utils.getCurrentTerm()) {
                SJ.Utils.setCurrentTerm(rep.term);
                if (global.document && document.getElementById('globalTermSelect')) {
                    document.getElementById('globalTermSelect').value = rep.term;
                }
            }
            if (opts.onDone) opts.onDone();
            // 通知当前页面即时刷新：课表导入由本模块直接写库，不经过各页原有的导入回调，
            // 不派发事件的话页面要切走再切回（整页重载）才能看到新数据。
            try {
                if (global.document && document.dispatchEvent && global.CustomEvent) {
                    document.dispatchEvent(new CustomEvent('sj:timetable-imported', {
                        detail: { term: rep.term, entries: rep.entries.length, classes: classCnt }
                    }));
                }
            } catch (e) { /* 老环境无 CustomEvent，忽略 */ }
            var changes = [];
            if (promoted.length) changes.push(promoted.length + ' 位教师改为「代课」');
            if (disabled.length) changes.push(disabled.length + ' 位教师改为「不带课」');
            SJ.Utils.alert('课表导入完成：' + classCnt + ' 个班级 / ' + rep.entries.length + ' 节课' +
                (changes.length ? '（已按课表自动将 ' + changes.join('、') + '）' : ''), 'success');
        };
        if (SJ.Utils.importConfirm) SJ.Utils.importConfirm(confirmOpts);
        else if (errs.length) SJ.Utils.alert('导入失败：\n' + errs.slice(0, 8).join('\n'), 'error');
        else SJ.Utils.confirm('导入 ' + rep.entries.length + ' 节课？确认后覆盖对应班级本学期课表。', confirmOpts.onConfirm);
        return rep;
    }

    // 课程管理页直接走 ExcelExport.importExcel(file, cb, headerMap)。
    // 这里在不改动原导入器的前提下，识别到主系统网格课表时转给本模块。
    function patchExcelExport() {
        var EE = global.ExcelExport;
        if (!EE || !EE.importExcel || EE.__timetableGridPatched || !XLSXLib()) return;
        var orig = EE.importExcel;
        EE.importExcel = function (file, cb, headerMap) {
            var isCourse = false;
            if (headerMap) {
                Object.keys(headerMap).forEach(function (k) {
                    if (headerMap[k] === 'subjectName' || headerMap[k] === 'teacherName') isCourse = true;
                });
            }
            if (!isCourse) return orig.apply(this, arguments);
            var self = this, args = arguments;
            readFile(file).then(function (wb) {
                if (!isGrid(wb)) return orig.apply(self, args);
                return importWorkbook(wb, { fileName: file && file.name, headerMap: headerMap });
            }).catch(function () { return orig.apply(self, args); });
        };
        EE.__timetableGridPatched = true;
    }
    patchExcelExport();
    if (global.document) {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', patchExcelExport);
        setTimeout(patchExcelExport, 1000);
    }

    global.SJ.TimetableGridImport = {
        readFile: readFile,
        isGrid: isGrid,
        parseWorkbook: parseWorkbook,
        importWorkbook: importWorkbook,
        patch: patchExcelExport
    };
})(window);
