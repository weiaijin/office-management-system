﻿﻿﻿/* ===================================================================
 * notice-module.js  发布通知模块（主系统共用）
 * 功能：固定模板（开学/放假/会议/考试/收费/活动/其他）+ 公文格式预览
 *       打印 / 导出 Word / 复制文本 / 通知记录保存调出
 * 用法：SJ.NoticeModule.mount($content)
 * =================================================================== */
(function (global) {
    var $ = global.jQuery;
    var SJ = global.SJ || {};

    /* ==================== 工具函数 ==================== */
    function pad2(n) { return n < 10 ? '0' + n : '' + n; }
    var WEEK_CN = ['日', '一', '二', '三', '四', '五', '六'];
    function todayYmd() { var d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
    function addDaysYmd(days) { var d = new Date(); d.setDate(d.getDate() + days); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
    function parseYmd(ymd) { var d = new Date((ymd || todayYmd()) + 'T00:00:00'); return isNaN(d.getTime()) ? new Date() : d; }
    function dateCN(ymd) { var d = parseYmd(ymd); return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日'; }
    function weekCN(ymd) { return '星期' + WEEK_CN[parseYmd(ymd).getDay()]; }
    function dayCount(a, b) { return Math.round((parseYmd(b) - parseYmd(a)) / 86400000) + 1; }
    function currentMonthCN() { var d = new Date(); return d.getFullYear() + '年' + (d.getMonth() + 1) + '月'; }
    /* 按当前日期自动识别学年学期：8月—次年1月为第一学期，2—7月为第二学期 */
    function currentTermName() {
        var d = new Date(), y = d.getFullYear(), m = d.getMonth() + 1, sy, term;
        if (m >= 8) { sy = y; term = 1; }
        else if (m === 1) { sy = y - 1; term = 1; }
        else { sy = y - 1; term = 2; }
        return sy + '—' + (sy + 1) + '学年第' + (term === 1 ? '一' : '二') + '学期';
    }
    function fmtTime(ts) { var d = new Date(ts); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
    function dv(ymd) { return { ymd: ymd, cn: dateCN(ymd), week: weekCN(ymd) }; }
    /** 学期名称转为公文写法：2026-2027第一学期 → 2026—2027学年第一学期 */
    function termDocCN(t) {
        var m = /^(\d{4})[-—](\d{4})(第[一二]学期)$/.exec(t || '');
        return m ? (m[1] + '—' + m[2] + '学年' + m[3]) : (t || '本学期');
    }
    /** 当前学期：优先取右上角学期选择器（系统当前学期），未设置时才按日期推算 */
    function systemTermName() {
        var t = '';
        try { t = (SJ.Utils && SJ.Utils.getCurrentTerm) ? SJ.Utils.getCurrentTerm() : ''; } catch (e) {}
        return t ? termDocCN(t) : currentTermName();
    }
    /** 「考试名称」下拉选项：取「考试类型」设置里已启用的考试，顺序与「安排监考」一致 */
    function examTypeNames() {
        var arr = [];
        try { arr = (SJ.Dao && SJ.Dao.list) ? (SJ.Dao.list(SJ.KEYS.EXAM_TYPES) || []) : []; } catch (e) { arr = []; }
        arr = arr.filter(function (e) { return e && e.name && e.enabled !== false; })
            .sort(function (a, b) { return (a.sort || 99) - (b.sort || 99); })
            .map(function (e) { return String(e.name); });
        return arr.length ? arr : ['期中考试', '期末考试'];
    }
    /** 公文标题：关于 + 学年学期 + 事由 + 通知（GB/T 9704 标题由事由和文种组成） */
    function tAbout(reason, withTerm) {
        return function (v) {
            var t = withTerm === false ? '' : ((v && v.term) ? termDocCN(v.term) : currentTermName());
            return '关于' + t + reason + '的通知';
        };
    }

    /* 本学年实际开办的低年级（幼儿园、学前班、一、二年级）：用于读题要求，未开办的年级不写入通知 */
    function lowGradesRequiringRead() {
        var low = /幼儿|学前|一年级|二年级/;
        return currentGradeNames().filter(function (n) { return low.test(n); });
    }
    /* 读题要求：只读原题、每题两遍、不作说明（各校考试管理制度通行表述） */
    function readQuestionText() {
        var gs = lowGradesRequiringRead();
        if (!gs.length) return '';
        var label = gs.length > 1 ? gs.slice(0, -1).join('、') + '及' + gs[gs.length - 1] : gs[0];
        return label + '试卷需要读题的，由监考教师逐题朗读原题，每题读两遍，不作任何说明或提示。';
    }

    /* 当前学期实际开办的年级（按年级名称排序，用于按开办年级生成通知内容） */
    var GRADE_ORD = { '一年级': 1, '二年级': 2, '三年级': 3, '四年级': 4, '五年级': 5, '六年级': 6, '七年级': 7, '八年级': 8, '九年级': 9 };
    var NUM_CN = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
    function currentGradeNames() {
        var names = [], seen = {}, hasClass = {}, classGrade = {}, hasStudentGrade = {}, classCount = 0, studentCount = 0;
        try {
            var term = (SJ.Utils && SJ.Utils.getCurrentTerm) ? SJ.Utils.getCurrentTerm() : '';
            var grades = [], classes = [], students = [];
            if (SJ.Dao && SJ.Dao.listByTerm) {
                grades = SJ.Dao.listByTerm(SJ.KEYS.GRADES, term) || [];
                classes = SJ.Dao.listByTerm(SJ.KEYS.CLASSES, term) || [];
                students = SJ.Dao.listByTerm(SJ.KEYS.STUDENTS, term) || [];
            } else if (SJ.Dao && SJ.Dao.list) {
                grades = (SJ.Dao.list(SJ.KEYS.GRADES) || []).filter(function (g) { return !g.term || g.term === term; });
                classes = (SJ.Dao.list(SJ.KEYS.CLASSES) || []).filter(function (c) { return !c.term || c.term === term; });
                students = (SJ.Dao.list(SJ.KEYS.STUDENTS) || []).filter(function (s) { return !s.term || s.term === term; });
            }
            var hasStudentClass = {};
            students.forEach(function (s) {
                if (s && s.classId) { hasStudentClass[s.classId] = true; studentCount++; }
            });
            classes.forEach(function (c) {
                if (!c || !c.gradeId) return;
                hasClass[c.gradeId] = true;
                classGrade[c.id] = c.gradeId;
                classCount++;
                if (hasStudentClass[c.id]) hasStudentGrade[c.gradeId] = true;
            });
            grades.forEach(function (g) {
                var n = String((g && g.name) || '').trim();
                if (!n || seen[n]) return;
                // 只保留本学期真正开办的年级：以有学生的班级为准，其次按班级记录
                if (g.id) {
                    if (studentCount && !hasStudentGrade[g.id]) return;
                    if (!studentCount && classCount && !hasClass[g.id]) return;
                }
                seen[n] = true;
                names.push(n);
            });
        } catch (e) {}
        var rank = function (n) {
            if (/幼儿/.test(n)) return 0;
            if (/学前/.test(n)) return 1;
            return GRADE_ORD[n] || 99;
        };
        names.sort(function (a, b) { return rank(a) - rank(b); });
        return names;
    }
    /* 年级简称：一年级…六年级连续开办时写作“一至六年级” */
    function primaryGradeLabel() {
        var names = currentGradeNames().filter(function (n) { return !(/幼儿|学前/.test(n)); });
        var nums = names.map(function (n) { return GRADE_ORD[n]; }).filter(Boolean).sort(function (a, b) { return a - b; });
        if (!nums.length) return names.join('、');
        if (nums.length === nums[nums.length - 1] - nums[0] + 1) {
            return NUM_CN[nums[0]] + '至' + NUM_CN[nums[nums.length - 1]] + '年级';
        }
        return names.join('、');
    }
    /* 当前学期开办的学前类年级（学前班优先，其次幼儿园） */
    function preschoolGradeName() {
        var names = currentGradeNames();
        for (var i = 0; i < names.length; i++) if (/学前/.test(names[i])) return names[i];
        for (var j = 0; j < names.length; j++) if (/幼儿/.test(names[j])) return names[j];
        return '';
    }
    /* 考试科目安排表：只写当前学期实际开办的年级 */
    function examPlanDef(a, b, c) {
        var pl = primaryGradeLabel();
        var ps = preschoolGradeName();
        var morning = (pl ? pl + '语文' : '语文') + '8:00—10:00';
        if (ps) morning += '；' + ps + '拼音8:00—10:00';
        var afternoon = (pl ? pl + '品德' : '品德') + '15:00—16:30';
        if (ps) afternoon += '；' + ps + '语言15:00—16:30';
        return [
            '日期|上午|下午',
            dateCN(a) + '|缅文8:00—9:30；英文10:00—11:30|佤文15:00—16:30',
            dateCN(b) + '|' + morning + '|' + afternoon,
            dateCN(c) + '|数学8:00—10:00|打扫环境区、教室、宿舍卫生（14:00—17:00）'
        ].join('\n');
    }

    /** 期中质量检测安排表默认内容（与考试起止日期默认值对应） */
    function midtermPlanDef() {
        return examPlanDef(addDaysYmd(4), addDaysYmd(5), addDaysYmd(6));
    }
    function finalPlanDef() {
        return examPlanDef(addDaysYmd(21), addDaysYmd(22), addDaysYmd(23));
    }

    /** 伙食费标准（普通学生与职工/胶农子女分列，便于学校按实际调整） */
    function mealStdDef() {
        return [
            '佤邦户籍、外地户籍、非胶农学生，统一执行以下标准：',
            '1. 住校生：300元/人/月；',
            '2. 走读生（一餐）：150元/人/月；',
            '3. 走读生（两餐）：300元/人/月；',
            '4. 职工子女、胶农子女住校生：100元/人/月。'
        ].join('\n');
    }

    /* ==================== 模板库 ==================== */
    var TPL_CATS = [
        { key: 'zonghe',  name: '综合' },
        { key: '学校',    name: '学校' },
        { key: '办公室',  name: '办公室' },
        { key: '教务处',  name: '教务处' },
        { key: '政教处',  name: '政教处' },
        { key: '总务处',  name: '总务处' },
        { key: '财务处',  name: '财务处' }
    ];

    function fMeetingTime(def) { return { key: 't1', label: '时间', type: 'time', def: def || '16:10' }; }
    function fMeetingDate() { return { key: 'd1', label: '日期', type: 'date', def: todayYmd }; }
    function fMeetingLoc(def) { return { key: 'loc', label: '地点', type: 'text', def: def || '学校会议室' }; }
    function fHolidayFields(defDays) {
        var n = defDays || 3;
        return [
            { key: 'd1', label: '放假开始日期', type: 'date', def: todayYmd },
            { key: 'd2', label: '放假结束日期', type: 'date', def: function () { return addDaysYmd(n - 1); } },
            { key: 'd3', label: '走读生返校上课日期', type: 'date', def: function () { return addDaysYmd(n); } },
            { key: 't3', label: '走读生到校时间', type: 'time', def: '07:30' },
            { key: 'd4', label: '住校生返校日期', type: 'date', def: function () { return addDaysYmd(n - 1); } },
            { key: 't4', label: '住校生返校时间', type: 'time', def: '17:00' }
        ];
    }
    function holidayBodyBuilder(name) {
        return function (v) {
            return [
                '根据佤邦教育主管部门节假日安排的通知精神，结合我校实际，现将' + name + '放假安排通知如下：',
                '一、放假时间：' + v.d1.cn + '至' + v.d2.cn + '放假，共' + dayCount(v.d1.ymd, v.d2.ymd) + '天。',
                '二、返校安排：',
                '1. 住校生：' + v.d4.cn + '' + v.t4 + '前返校报到，当晚正常上晚自习；',
                '2. 走读生：' + v.d3.cn + '' + v.t3 + '前到校，正常上课。',
                '三、注意事项：',
                '1. 放假期间，请家长切实履行监护职责，注意学生交通、防溺水、防火防电及饮食卫生安全；',
                '2. 请学生认真完成假期作业，合理安排作息时间，坚持体育锻炼；',
                '3. 请全体师生按时返校，以饱满的精神状态投入工作学习。',
                '特此通知。'
            ];
        };
    }

    /* 代课安排值格式：张三:3,4;李四:5 → 「初一3班 第3节（语文）、初一4班 第4节（语文）由张三老师代课」
       ND_SUB_SUBJ = 第几节 → 学科名
       ND_SUB_CLASS = 第几节 → 班级名（可能多个，"/" 拼接） */
    var ND_SUB_SUBJ = {};
    var ND_SUB_CLASS = {};
    /* 把数字节次转用户看得懂的标签：
       idx=0：按学科名智能显示——周一小学初中是"班会"，其他日/学前班是"晨读"；
       idx=8：晚自习；其他=第X节 */
    function periodLabel(n, sub) {
        n = String(n || '');
        sub = sub || '';
        if (n === '0') return (sub.indexOf('班会') >= 0 ? '班会' : '晨读');
        if (n === '8') return '晚自习';
        if (n === '1') return '第1节';
        if (n === '2') return '第2节';
        if (n === '3') return '第3节';
        if (n === '4') return '第4节';
        if (n === '5') return '第5节';
        if (n === '6') return '第6节';
        if (n === '7') return '第7节';
        return '第' + n + '节';
    }
    // 代课安排 → 表格行：按节次排序，输出「班级 | 节次 | 学科 | 代课教师」
    function formatSubsRows(str, subPeriods) {
        subPeriods = subPeriods || 'all';
        var rows = [];
        String(str || '').split(';').forEach(function (item) {
            if (!item) return;
            var p = item.split(':');
            var name = (p[0] || '').trim();
            if (!name) return;
            (p[1] || '').split(',').filter(Boolean).forEach(function (n) {
                var nn = Number(n);
                if (subPeriods === 'am' && nn > 4) return;
                if (subPeriods === 'pm' && nn < 5) return;
                var sub = ND_SUB_SUBJ[String(n)] || '';
                var cls = (ND_SUB_CLASS[String(n)] || '').replace(/\//g, '、');
                rows.push({ n: nn, cells: [cls || '—', periodLabel(n, sub), sub || '—', name] });
            });
        });
        rows.sort(function (a, b) { return a.n - b.n; });
        return rows.map(function (r) { return r.cells; });
    }

    /* 公文行级判定（GB/T 9704—2012 7.3.3）：一、→黑体， （一）→楷体， 1./（1）→仿宋；
       独立标题整行用对应字体；「一、小标题：正文」仅小标题部分加粗，正文仍为仿宋常规 */
    function ndLineLevel(s) {
        var RE = [
            /^([一二三四五六七八九十]+、)([^：:。，；]{1,14})([：:]?)([\s\S]*)$/,
            /^（([一二三四五六七八九十]+)）([^：:。，；]{1,16})([：:]?)([\s\S]*)$/,
            /^([0-9]+[.．、])([^：:。，；]{1,20})([：:]?)([\s\S]*)$/,
            /^（([0-9]+)）([^：:。，；]{1,20})([：:]?)([\s\S]*)$/
        ];
        for (var i = 0; i < RE.length; i++) {
            var m = s.match(RE[i]);
            if (!m) continue;
            if (!m[4]) return { lvl: i + 1, head: s, rest: '' };
            if (/^[：:]$/.test(m[3])) return { lvl: i + 1, head: m[1] + m[2] + m[3], rest: m[4] };
        }
        return null;
    }

    /* 结束语规范（GB/T 9704—2012）：公文正文结束后，「特此通知」另起一行、空两格，
       不得紧跟在上段句末。模板与手工输入统一在此拆分，预览、导出、复制文本保持一致 */
    function ndBodyLines(text) {
        var out = [];
        String(text || '').split('\n').forEach(function (line) {
            var m = /^([\s\S]+?[。！？!?])\s*(特此通知[。．.]?)$/.exec(line.trim());
            if (m) { out.push(m[1]); out.push(m[2]); }
            else out.push(line);
        });
        return out;
    }

    /* 在「安排监考」的考场编排记录中定位与通知一致的那一场考试：
       先按考试名称精确匹配，再互相包含，再按「期中/期末/月考」等关键词匹配；
       仅当本学期只有一场考试编排时才兜底使用，避免把其他考试的数据混入通知 */
    function pickExamRec(recs, examHint) {
        var hint = String(examHint || '').trim();
        var latest = function () {
            return recs.slice().sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); })[0] || null;
        };
        if (!hint) return latest();
        var i;
        for (i = 0; i < recs.length; i++) if (String(recs[i].examName || '') === hint) return recs[i];
        for (i = 0; i < recs.length; i++) {
            var n = String(recs[i].examName || '');
            if (n && (n.indexOf(hint) >= 0 || hint.indexOf(n) >= 0)) return recs[i];
        }
        // 同一类考试常有不同叫法（如「期中考试」「期中质量检测」「半期考试」），按关键词归组匹配
        var KW_GROUPS = [['期中', '半期'], ['期末'], ['月考', '月度'], ['单元'], ['模拟'], ['统考', '联考']];
        for (var k = 0; k < KW_GROUPS.length; k++) {
            var grp = KW_GROUPS[k], hit = false;
            for (var j = 0; j < grp.length; j++) if (hint.indexOf(grp[j]) >= 0) hit = true;
            if (!hit) continue;
            for (i = 0; i < recs.length; i++) {
                var nm = String(recs[i].examName || '');
                for (var j2 = 0; j2 < grp.length; j2++) if (nm.indexOf(grp[j2]) >= 0) return recs[i];
            }
        }
        // 未匹配到本场考试时返回空，避免把其他考试的数据顶替进来
        return null;
    }

    /* 读取「安排监考」当前学期的考场编排 + 监考安排，生成通知正文里的监考表（表格行用 | 分隔，首行为表头） */
    function invigTableBlock(examHint) {
        var out = { title: '', lines: [], outside: [] };
        try {
            var term = (SJ.Utils && SJ.Utils.getCurrentTerm) ? SJ.Utils.getCurrentTerm() : '';
            function byTerm(key) {
                try {
                    if (SJ.Dao && SJ.Dao.listByTerm) return SJ.Dao.listByTerm(key, term) || [];
                    if (SJ.Dao && SJ.Dao.list) return (SJ.Dao.list(key) || []).filter(function (r) { return !r.term || r.term === term; });
                } catch (e) {}
                return [];
            }
            var rec = pickExamRec(byTerm(SJ.KEYS.EXAM_ROOMS), examHint);
            if (!rec || !Array.isArray(rec.rooms) || !rec.rooms.length) {
                out.lines = ['（暂无本场考试的考场编排数据，请先在「安排监考」中完成考场编排与监考安排。）'];
                out.title = rec ? String(rec.examName || '') : '';
                return out;
            }
            out.title = String(rec.examName || '');
            var classMap = {};
            byTerm(SJ.KEYS.CLASSES).forEach(function (c) { classMap[c.id] = c; });
            var gradeMap = {};
            byTerm(SJ.KEYS.GRADES).forEach(function (g) { gradeMap[g.id] = g.name || ''; });
            // 班级名称带上年级，避免不同年级同名班级分不清（如“一年级1班”）
            var classNameOf = function (c) {
                if (!c) return '';
                var cn = String(c.name || '');
                var gn = String(gradeMap[c.gradeId] || '');
                if (gn && cn.indexOf(gn) < 0) cn = gn + cn;
                return cn;
            };
            var teacherMap = {};
            byTerm(SJ.KEYS.TEACHERS).forEach(function (t) { if (!t.resign) teacherMap[t.id] = t; });
            var stuCount = {};
            byTerm(SJ.KEYS.STUDENTS).forEach(function (s) {
                if (s.dropout) return;
                stuCount[s.classId] = (stuCount[s.classId] || 0) + 1;
            });
            // 只取本场考试（同学期、同考试名称）的监考记录，与「安排监考」页面口径一致，
            // 避免把同学期其他考试（如期末）的监考老师混进来
            var records = byTerm(SJ.KEYS.INVIGILATION).filter(function (x) {
                return String(x.examName || '') === out.title;
            });
            out.lines.push('考场|考场地点|班级|人数|监考教师');
            var rows = rec.rooms.map(function (r, i) {
                var roomNo = String(r.roomNo || (i + 1));
                var cls = (r.classIds || []).map(function (id) {
                    return classNameOf(classMap[id]);
                }).filter(Boolean).join('、');
                var num = (r.students && r.students.length) ? r.students.length
                    : (r.classIds || []).reduce(function (n, id) { return n + (stuCount[id] || 0); }, 0);
                var roomRecs = records.filter(function (x) { return String(x.classId) === 'ROOM:' + roomNo; });
                if (!roomRecs.length) {
                    // 兼容按班级（而非考场号）保存的旧数据，与「安排监考」页面显示口径一致
                    (r.classIds || []).forEach(function (cid) {
                        roomRecs = roomRecs.concat(records.filter(function (x) { return x.classId === cid; }));
                    });
                }
                var names = [];
                roomRecs.forEach(function (x) {
                    (x.teachers || []).forEach(function (id) {
                        var t = teacherMap[id];
                        if (t && t.name && names.indexOf(t.name) < 0) names.push(t.name);
                    });
                });
                return {
                    no: parseInt(r.roomNo, 10) || (i + 1),
                    line: [
                        r.name || ('考场' + roomNo),
                        r.location || '—',
                        cls || '—',
                        String(num || '—'),
                        names.join('、') || '—'
                    ].join('|')
                };
            }).sort(function (a, b) { return a.no - b.no; });
            rows.forEach(function (x) { out.lines.push(x.line); });
            var outsideMap = {};
            try { outsideMap = SJ.Store.getJSON('sj_exam_invig_outside') || {}; } catch (e) {}
            var outsideIds = outsideMap[String(term) + '||' + out.title] || [];
            out.outside = (outsideIds || []).map(function (id) { return teacherMap[id] ? (teacherMap[id].name || '') : ''; }).filter(Boolean);
        } catch (e) {
            out.lines = ['（读取监考数据失败，请刷新页面后重试。）'];
        }
        return out;
    }
    function invigTableArr(arr, examHint) {
        var blk = invigTableBlock(examHint);
        arr = arr.concat(blk.lines);
        if (blk.outside && blk.outside.length) {
            arr.push('备注：场外监考人员负责全部考场，本场考试场外监考为' + blk.outside.join('、') + '。');
        }
        return arr;
    }

    /* 读取「批改管理」当前学期的阅卷任务，按学科+阅卷教师汇总，生成通知正文里的阅卷安排表 */
    function gradingTableBlock(examHint) {
        var out = { lines: [] };
        try {
            var term = (SJ.Utils && SJ.Utils.getCurrentTerm) ? SJ.Utils.getCurrentTerm() : '';
            var tasks = (SJ.Dao && SJ.Dao.listByTerm)
                ? (SJ.Dao.listByTerm(SJ.KEYS.GRADING_TASKS, term) || [])
                : ((SJ.Dao && SJ.Dao.list) ? (SJ.Dao.list(SJ.KEYS.GRADING_TASKS) || []) : []);
            var hint = String(examHint || '').trim();
            if (hint) {
                var exact = tasks.filter(function (t) { return String(t.examName || '') === hint; });
                tasks = exact.length ? exact
                    : tasks.filter(function (t) { return String(t.examName || '').indexOf(hint) >= 0; });
            }
            if (!tasks.length) {
                out.lines = ['（暂无阅卷安排数据，请先在「批改管理」中完成阅卷安排。）'];
                return out;
            }
            var STANDARD = ['语文', '语言', '拼音', '数学', '佤语', '缅文', '英文', '道法', '体育'];
            function rank(n) { var i = STANDARD.indexOf(String(n || '').trim()); return i < 0 ? 999 : i; }
            // 学科名称：优先任务快照，其次学科表（与批改管理页面显示一致）
            var smap = {};
            try {
                (SJ.Dao.list(SJ.KEYS.SUBJECTS) || []).forEach(function (s) { if (s && s.id) smap[s.id] = s; });
            } catch (eSub) {}
            function subjectOf(t) {
                return String(t.subjectName || (smap[t.subjectId] && smap[t.subjectId].name) || '').trim();
            }
            // 与「批改管理」页口径一致：只列 9 个规范学科，排除已勾选的不批改学科
            var excluded = {};
            try {
                (SJ.Store.getJSON('sj_grading_excluded_subjects') || []).forEach(function (id) { excluded[id] = true; });
            } catch (eEx) { excluded = {}; }
            tasks = tasks.filter(function (t) {
                if (rank(subjectOf(t)) >= 999) return false;
                if (excluded[t.subjectId]) return false;
                return true;
            });
            if (!tasks.length) {
                out.lines = ['（暂无阅卷安排数据，请先在「批改管理」中完成阅卷安排。）'];
                return out;
            }
            // 试卷份数：与页面一致，以学生名册在读人数为准，名册为空时才用任务保存的份数
            var paperOfClass = {};
            try {
                (SJ.Dao.listByTerm(SJ.KEYS.STUDENTS, term) || []).forEach(function (s) {
                    if (!s || !s.classId || s.dropout) return;
                    paperOfClass[s.classId] = (paperOfClass[s.classId] || 0) + 1;
                });
            } catch (eStu) {}
            function papersOf(t) {
                var n = paperOfClass[t.classId] || 0;
                return n > 0 ? n : Number(t.total || 0);
            }
            // 复核人实时计算（与批改管理页面一致）：该学科组长 + 该班级该学科任课老师（排除批改教师本人）
            var tmap = {};
            try {
                (SJ.Dao.list(SJ.KEYS.TEACHERS) || []).forEach(function (x) { if (x && x.id) tmap[x.id] = x; });
            } catch (e0) {}
            var leadsAll = {};
            try { leadsAll = SJ.Store.getJSON('sj_grading_subject_leads') || {}; } catch (e1) { leadsAll = {}; }
            var leads = leadsAll[term] || {};
            // 与批改管理页一致：本学科未设组长时，沿用同科类（语文组/数学组/缅英组/佤文组）已设置的组长
            function subjNameOf(id) { return String((smap[id] && smap[id].name) || '').trim(); }
            function familyOf(name) {
                if (/语文|语言|拼音|阅读|写作|作文|写字|书法/.test(name)) return '语文组';
                if (/数学|算术/.test(name)) return '数学组';
                if (/缅|英|外语/.test(name)) return '缅英组';
                if (/佤/.test(name)) return '佤文组';
                return name || '其他';
            }
            function leadOf(sid) {
                if (leads[sid]) return leads[sid];
                var fam = familyOf(subjNameOf(sid));
                for (var k in leads) {
                    if (leads[k] && familyOf(subjNameOf(k)) === fam) return leads[k];
                }
                return '';
            }
            var selfMap = {};
            try {
                (SJ.Dao.listByTerm(SJ.KEYS.COURSES, term) || []).forEach(function (c) {
                    if (!c.classId || !c.subjectId) return;
                    var tid = c.teacherId;
                    if (!tid && c.teacherName) {
                        var nm = String(c.teacherName).trim();
                        Object.keys(tmap).forEach(function (k) {
                            if (!tid && String(tmap[k].name || '').trim() === nm) tid = k;
                        });
                    }
                    if (!tid) return;
                    (selfMap[c.classId + '|' + c.subjectId] = selfMap[c.classId + '|' + c.subjectId] || {})[tid] = true;
                });
            } catch (e2) { selfMap = {}; }
            function nameOfTeacher(id) { return (tmap[id] && tmap[id].name) || ''; }
            function reviewersFor(t) {
                var out = [], seen = {};
                var lid = leadOf(t.subjectId);
                if (lid) {
                    var ln = nameOfTeacher(lid);
                    if (ln) { out.push(ln); seen[lid] = true; }
                }
                var pool = selfMap[t.classId + '|' + t.subjectId] || {};
                Object.keys(pool).forEach(function (id) {
                    if (id === t.teacherId || seen[id]) return;
                    var nm = nameOfTeacher(id);
                    if (!nm) return;
                    seen[id] = true;
                    out.push(nm);
                });
                return out;
            }
            var gradeRank = {}, gradeNameMap = {};
            try {
                (SJ.Dao.listByTerm(SJ.KEYS.GRADES, term) || []).forEach(function (g, i) {
                    if (!g || !g.id) return;
                    gradeRank[g.id] = i;
                    gradeNameMap[g.id] = g.name || '';
                });
            } catch (eGr) {}
            // 按批改教师合并：同一教师一行，其批改的全部班级汇总到「批改班级」，份数累加
            var rows = tasks.map(function (t) {
                return {
                    subject: subjectOf(t),
                    teacher: String(t.teacherName || nameOfTeacher(t.teacherId) || '待分配'),
                    grade: String(t.gradeName || gradeNameMap[t.gradeId] || ''),
                    className: String(t.className || ''),
                    gradeKey: gradeRank[t.gradeId] === undefined ? 99 : gradeRank[t.gradeId],
                    papers: papersOf(t),
                    reviewers: reviewersFor(t)
                };
            });
            var groups = {}, order = [];
            rows.forEach(function (r) {
                var g = groups[r.teacher];
                if (!g) {
                    g = groups[r.teacher] = { teacher: r.teacher, items: [], papers: 0, revs: [], revSeen: {} };
                    order.push(r.teacher);
                }
                g.items.push(r);
                g.papers += r.papers;
                r.reviewers.forEach(function (nm) {
                    if (!g.revSeen[nm]) { g.revSeen[nm] = true; g.revs.push(nm); }
                });
            });
            // 按批改教师排序：同一教师一行，依次编号
            order.sort(function (a, b) {
                var ua = a === '待分配' ? 1 : 0, ub = b === '待分配' ? 1 : 0;
                if (ua !== ub) return ua - ub;
                return a.localeCompare(b, 'zh');
            });
            out.lines.push('序号|批改教师|批改班级|份数|复核人');
            order.forEach(function (name, idx) {
                var g = groups[name];
                g.items.sort(function (a, b) {
                    if (a.gradeKey !== b.gradeKey) return a.gradeKey - b.gradeKey;
                    var cc = a.className.localeCompare(b.className, 'zh', { numeric: true });
                    if (cc) return cc;
                    return rank(a.subject) - rank(b.subject);
                });
                // 批改班级按学科归组紧凑书写：同学科班级顿号连排、学科名只在组末写一次，组间用分号隔开
                // 示例：学前班2班语文；一年级3班、二年级4班道法；六年级3班语文
                var subSeen = {}, subList = [];
                g.items.forEach(function (r) {
                    if (!subSeen[r.subject]) { subSeen[r.subject] = true; subList.push(r.subject); }
                });
                subList.sort(function (a, b) { return rank(a) - rank(b); });
                var bySub = {};
                g.items.forEach(function (r) {
                    (bySub[r.subject] = bySub[r.subject] || []).push((r.grade + r.className) || '—');
                });
                var classTxt = subList.map(function (s) {
                    return bySub[s].join('、') + s;
                }).join('；');
                out.lines.push([
                    String(idx + 1),
                    g.teacher,
                    classTxt,
                    String(g.papers),
                    g.revs.join('、') || '—'
                ].join('|'));
            });
            // 表格下方统一标注各科类（学科）组长，复核人列不再逐个标注「（组长）」
            // 顺序按文种：中文类（语文、数学、体育、科学、信息、道法、音乐、美术、劳动）→ 缅英组 → 佤文组
            var FAM_SORT = { '语文组': 0, '数学组': 1, '体育': 2, '科学': 3, '信息': 4, '道法': 5, '音乐': 6, '美术': 7, '劳动': 8, '缅英组': 100, '佤文组': 200 };
            var famLead = {}, famOrder = [];
            tasks.forEach(function (t) {
                var lid = leadOf(t.subjectId);
                if (!lid || !nameOfTeacher(lid)) return;
                var fam = familyOf(subjectOf(t));
                if (famLead[fam] === undefined) {
                    famLead[fam] = lid;
                    famOrder.push(fam);
                }
            });
            if (famOrder.length) {
                famOrder.sort(function (a, b) {
                    var ka = FAM_SORT[a] === undefined ? 50 : FAM_SORT[a];
                    var kb = FAM_SORT[b] === undefined ? 50 : FAM_SORT[b];
                    return ka - kb;
                });
                out.lines.push('注：' + famOrder.map(function (fam) {
                    return fam + '组长：' + nameOfTeacher(famLead[fam]);
                }).join('；') + '。');
            }
        } catch (e) {
            out.lines = ['（读取阅卷安排数据失败，请刷新页面后重试。）'];
        }
        return out;
    }
    function gradingTableArr(arr, examHint) {
        return arr.concat(gradingTableBlock(examHint).lines);
    }

    /* 按考场类型判定是否存在交叉考场（交叉、合并即交叉、交叉不合并，或一个考场含多个班级） */
    function invigRoomStat(examHint) {
        var stat = { hasData: false, roomCount: 0, hasCross: false, crossRooms: [] };
        try {
            var term = (SJ.Utils && SJ.Utils.getCurrentTerm) ? SJ.Utils.getCurrentTerm() : '';
            var roomRecs = (SJ.Dao && SJ.Dao.listByTerm)
                ? (SJ.Dao.listByTerm(SJ.KEYS.EXAM_ROOMS, term) || [])
                : ((SJ.Dao && SJ.Dao.list) ? (SJ.Dao.list(SJ.KEYS.EXAM_ROOMS) || []).filter(function (r) { return !r.term || r.term === term; }) : []);
            var rec = pickExamRec(roomRecs, examHint);
            if (!rec || !Array.isArray(rec.rooms) || !rec.rooms.length) return stat;
            stat.hasData = true;
            stat.roomCount = rec.rooms.length;
            rec.rooms.forEach(function (r, i) {
                var t = String((r && r.type) || '');
                var cross = (t === 'cross' || t === 'both' || t === 'crossKeep' ||
                    ((r.classIds || []).length > 1) || /交叉|合并/.test(String((r && r.typeText) || '')));
                if (cross) {
                    stat.hasCross = true;
                    stat.crossRooms.push(String((r && r.name) || ('考场' + (r.roomNo || (i + 1)))));
                }
            });
        } catch (e) {}
        return stat;
    }

    /* 考试结束后事宜：按是否存在交叉考场，区分试卷分拣、装订与归档要求 */
    function examEndShort(examHint) {
        var st = invigRoomStat(examHint);
        if (st.hasData && st.hasCross) return '考试结束后，交叉考场须按班级分拣试卷后再装订上交，非交叉考场按考场整理上交';
        return '考试结束后，按规定流程整理并上交试卷';
    }
    function examEndText(examHint, loc) {
        loc = loc || '教务处';
        var st = invigRoomStat(examHint);
        if (st.hasData && st.hasCross) {
            var tag = (st.crossRooms.length && st.crossRooms.length <= 4) ? '（' + st.crossRooms.join('、') + '）' : '';
            return '（四）考试结束后，按座位顺序收齐试卷。交叉考场' + tag +
                '须按班级分拣、清点，按班级分别装订密封，试卷封面注明考场、班级、科目及份数；非交叉考场按考场装订密封，封面注明考场、科目及份数。核对份数无误后及时交回' + loc + '验收归档，不得混装、漏装或延误。';
        }
        return '（四）考试结束后，按座位顺序收齐、清点试卷，核对份数无误后按考场装订密封，封面注明考场、科目及份数，及时交回' + loc + '验收归档，不得延误。';
    }

    var TEMPLATES = [
        /* ========== 办公室 / 政教处可编辑公文模板（字段可改，非固定正文） ========== */
        {
            id: 'bg_week12_meeting', cat: 'bangongshi', name: '周工作例会议程',
            title: function (v) { return '榮玲康胶队中小学第' + (v.week || '') + '周工作例会议程'; },
            dept: '办公室', docDate: '2026-11-22',
            fields: [
                { key: 'week', label: '周次', type: 'text', def: '十二' },
                { key: 'd1', label: '会议日期', type: 'date', def: '2026-11-22' },
                { key: 't1', label: '会议时间', type: 'time', def: '19:30' },
                { key: 'loc', label: '会议地点', type: 'text', def: '学校办公楼临时会议室' },
                { key: 'host', label: '主持人', type: 'text', def: '鲍鑫恩' },
                { key: 'recorder', label: '记录人', type: 'text', def: '李文明、田岩块' },
                { key: 'theme', label: '会议主题', type: 'text', def: '第十二周工作复盘与第十三周工作部署' },
                { key: 'attendees', label: '参会人员', type: 'text', def: '校长、缅文总管、政教处、教务处、财务处、总务处、阅览室、食堂、全体教师' }
            ],
            body: function (v) {
                return [
                    '一、会议信息',
                    '1. 会议名称：榮玲康胶队中小学第' + (v.week || '') + '周工作例会',
                    '2. 会议主题：' + (v.theme || ''),
                    '3. 会议时间：' + v.d1.cn + ' ' + (v.t1 || ''),
                    '4. 会议地点：' + (v.loc || ''),
                    '5. 主持人：' + (v.host || ''),
                    '6. 记录人：' + (v.recorder || ''),
                    '二、参会人员',
                    v.attendees || '',
                    '三、会议议程',
                    '1. 宣布会议纪律，确认会议议程；',
                    '2. 值班教师汇报工作小结；',
                    '3. 缅文总管工作指导；',
                    '4. 校长做工作指导；',
                    '5. 自由讨论。',
                    '四、会议纪律',
                    '1. 准时参会，不得迟到、早退或无故缺席，确需请假需提前向会议组织者报备并经批准。',
                    '2. 参会时需携带相关汇报材料、记录本及文具，做好会议内容记录。',
                    '3. 进入会场后保持安静，将通讯设备调至静音或关机状态，避免干扰会议秩序。',
                    '4. 汇报工作需简明扼要、聚焦重点，控制发言时长，不偏离会议主题。',
                    '5. 自由讨论环节应文明发言、理性交流，尊重他人观点，不随意打断他人讲话。',
                    '6. 遵守会场秩序，不随意走动、交头接耳或从事与会议无关的活动。',
                    '7. 严格遵守保密规定，不得泄露会议中涉及的未公开工作信息。',
                    '8. 自觉维护会场环境卫生，不随意丢弃杂物。'
                ];
            }
        },
        {
            id: 'zj_recite_competition', cat: 'zhengjiao', name: '朗诵比赛通知',
            title: function (v) { return '关于举办校园第' + (v.session || '') + '届朗诵比赛的通知'; },
            dept: '政教处', docDate: '2026-11-22',
            salute: '各班主任、全体师生：',
            fields: [
                { key: 'session', label: '届次', type: 'text', def: '一' },
                { key: 'd1', label: '作文征集截止日期', type: 'date', def: '2026-11-28' },
                { key: 'judges', label: '作文评审教师', type: 'text', def: '鲍鑫恩、李江忠、田岩块、李叶玖、秧冬新、鲍叶道、李文明' },
                { key: 'quota', label: '每班推选人数', type: 'text', def: '1—3' }
            ],
            body: function (v) {
                return [
                    '为丰富校园文化生活，厚植学生热爱佤邦、热爱校园的思想情怀，引导青少年树立远大理想，我校决定举办第' + (v.session || '') + '届校园朗诵比赛。现将有关事项通知如下：',
                    '一、活动主题：佤邦、我的家乡、我的理想、我的校园',
                    '二、参赛对象',
                    '一至六年级学生，分三个竞赛组别：',
                    '低段：1—2年级；',
                    '中段：3—4年级；',
                    '高段：5—6年级。',
                    '三、作品及参赛要求',
                    '1. 文稿征集：各班组织全体学生围绕佤邦、家乡美景、校园生活、成长理想等主题撰写作文。各班主任收集本班全部学生习作后报送语文教研组，由语文组教师统一评审筛选，确定优秀文稿作为本次朗诵比赛参赛稿件。',
                    '2. 朗诵形式为看稿朗诵。',
                    '3. 朗诵时长控制在10分钟以内，超时将酌情扣分。',
                    '4. 参赛选手朗诵时应做到语言流畅、仪态大方、情感真挚，充分展现我校少年学生良好精神风貌。',
                    '四、赛程安排',
                    '1. 作文征集与稿件评选：' + v.d1.cn + '前，各班完成主题作文布置、收集并全部报送语文教研组；语文组完成稿件评审，确定校级朗诵比赛参赛文稿。',
                    '2. 作文评审教师：' + (v.judges || '') + '。',
                    '3. 班级初选：各班使用语文教研组筛选后的优秀稿件，组织班级内部选拔，每班推选' + (v.quota || '') + '名选手代表班级参加校级比赛。',
                    '4. 校级比赛：具体比赛时间、地点另行通知。',
                    '五、奖项设置',
                    '低、中、高段分别设置一等奖、二等奖、三等奖。',
                    '一等奖奖品：',
                    '低段（1—2年级）学校专用作业本5本、铅笔5支。',
                    '中段（3—4年级）学校专用作业本5本、黑笔3支、尺子1套。',
                    '高段（5—6年级）学校专用作业本5本、黑笔3支、尺子1套。',
                    '二等奖奖品：',
                    '低段（1—2年级）学校专用作业本5本、铅笔3支。',
                    '中段（3—4年级）学校专用作业本5本、黑笔2支。',
                    '高段（5—6年级）学校专用作业本5本、黑笔2支。',
                    '三等奖奖品：低、中、高段均为学校专用作业本3本。',
                    '六、工作要求',
                    '1. 各班主任要协同语文教师做好主题作文布置、收集、报送工作，做到全员参与，不得遗漏任何一名学生。',
                    '2. 语文教研组严格开展作文评审工作，择优遴选朗诵参赛文稿，做好稿件登记与存档工作。',
                    '3. 各班认真组织班级初选，加强参赛选手的朗诵排练与指导，提升参赛质量。'
                ];
            }
        },
        /* ========== 开学类 ========== */
        {
            id: 'kx_open', cat: 'kaixue', name: '开学通知', title: tAbout('开学有关事项'),
            salute: '尊敬的家长朋友们、亲爱的同学们：',
            fields: [
                { key: 'term', label: '学期名称', type: 'text', def: currentTermName },
                { key: 'd1', label: '开学日期', type: 'date', def: todayYmd },
                { key: 't1', label: '报到时间', type: 'time', def: '08:00' }
            ],
            body: function (v) {
                return [
                    '根据上级教育主管部门的统一部署，结合我校实际，现将' + v.term + '开学有关事项通知如下：',
                    '一、开学时间：' + v.d1.cn + '正式开学，学生于当日' + v.t1 + '前到校报到注册。',
                    '二、报到地点：各班教室（班主任处）。',
                    '三、注意事项：',
                    '1. 请同学们携带假期作业及学习用品，按时到校报到；',
                    '2. 请家长按时接送学生，往返途中注意交通安全；',
                    '3. 学生入校须着装整洁，仪容仪表符合《中小学生日常行为规范》要求。',
                    '请各位家长、同学相互转告，按时到校。特此通知。'
                ];
            }
        },
        {
            id: 'kx_new', cat: 'kaixue', name: '新生报到通知', title: tAbout('新生入学报到有关事项'),
            salute: '亲爱的新同学及家长朋友们：',
            fields: [
                { key: 'd1', label: '报到日期', type: 'date', def: todayYmd },
                { key: 't1', label: '报到时间', type: 'time', def: '08:00' },
                { key: 'loc', label: '报到地点', type: 'text', def: '学校教学楼前广场' }
            ],
            body: function (v) {
                return [
                    '热烈欢迎你成为' + v.school + '大家庭的一员！现将新生入学报到有关事项通知如下：',
                    '一、报到时间：' + v.d1.cn + '' + v.t1 + '。',
                    '二、报到地点：' + v.loc + '。',
                    '三、携带材料：录取通知书、户口簿原件及复印件、近期一寸免冠照片4张。',
                    '四、报到流程：查看分班名单 → 到班主任处报到注册 → 到学校财务处缴纳相关费用 → 住宿生安排宿舍。',
                    '请各位新生及家长相互转告，按时到校报到。'
                ];
            }
        },
        {
            id: 'kx_ceremony', cat: 'kaixue', name: '开学典礼通知', title: tAbout('举行开学典礼', false),
            salute: '各处室、各年级、全体师生：',
            fields: [fMeetingDate(), { key: 't1', label: '时间', type: 'time', def: '08:30' }, { key: 'loc', label: '地点', type: 'text', def: '学校操场' }],
            body: function (v) {
                return [
                    '新学期伊始，学校定于' + v.d1.cn + '' + v.t1 + '在' + v.loc + '举行开学典礼。',
                    '请全体学生统一着校服，全体教职工正装出席，提前10分钟入场并按指定位置就座，保持会场秩序。',
                    '如遇恶劣天气，典礼顺延，具体时间另行通知。特此通知。'
                ];
            }
        },
        {
            id: 'kx_ceremony_ptm', cat: 'kaixue', name: '开学典礼暨家长会', title: tAbout('举行开学典礼暨家长会', false),
            salute: '各位家长、全体师生：',
            fields: [
                fMeetingDate(),
                { key: 't1', label: '时间', type: 'time', def: '08:30' },
                { key: 'loc', label: '典礼地点', type: 'text', def: '学校操场' },
                { key: 'loc2', label: '家长会地点', type: 'text', def: '各班教室' }
            ],
            body: function (v) {
                return [
                    '新学期伊始，为密切家校联系、形成育人合力，学校定于' + v.d1.cn + '' + v.t1 + '在' + v.loc + '举行开学典礼暨家长会。现将有关事项通知如下：',
                    '一、主要议程：',
                    '1. 升邦旗校旗，奏唱邦歌；',
                    '2. 校长致辞；',
                    '3. 教师代表、学生代表发言；',
                    '4. 典礼结束后，请家长移步' + v.loc2 + '参加班级家长会，由班主任介绍新学期班级管理及家校配合事项。',
                    '二、有关要求：',
                    '1. 全体学生统一着校服，教职工正装出席，提前10分钟入场并按指定位置就座；',
                    '2. 请家长按时到会，车辆有序停放在校门外指定区域，会议期间将手机调至静音；',
                    '3. 请父母一方尽量亲自参会，确不能到会的请提前与班主任联系。',
                    '家校携手，共育英才。特此通知。'
                ];
            }
        },
        {
            id: 'kx_workmeeting', cat: 'kaixue', name: '开学工作会议通知', title: tAbout('召开开学工作会议', false),
            salute: '全体教职工：',
            fields: [fMeetingDate(), { key: 't1', label: '时间', type: 'time', def: '15:00' }, fMeetingLoc()],
            body: function (v) {
                return [
                    '为扎实做好新学期开学各项准备工作，经研究，定于' + v.d1.cn + '' + v.t1 + '在' + v.loc + '召开开学工作会议，安排部署新学期开学工作。',
                    '请全体教职工按时参会，不得缺席。特此通知。'
                ];
            }
        },
        /* ========== 放假类 ========== */
        {
            id: 'fj_weekend', cat: 'fangjia', name: '周末放假通知', title: tAbout('周末放假安排', false),
            salute: '各位家长、全体师生：',
            fields: [
                { key: 'd2', label: '住校生返校日期', type: 'date', def: function () { return addDaysYmd(1); } },
                { key: 't2', label: '住校生返校时间', type: 'time', def: '17:00' },
                { key: 'd3', label: '走读生返校上课日期', type: 'date', def: function () { return addDaysYmd(2); } },
                { key: 't3', label: '走读生到校时间', type: 'time', def: '07:30' }
            ],
            body: function (v) {
                return [
                    '经学校研究决定，现将本周周末放假安排通知如下：',
                    '一、返校安排：',
                    '1. 住校生：' + v.d2.cn + v.t2 + '前返校，当晚正常上晚自习；',
                    '2. 走读生：' + v.d3.cn + v.t3 + '前到校，正常上课。',
                    '二、注意事项：',
                    '1. 放假期间，请家长切实履行监护职责，注意学生交通、防溺水及饮食安全；',
                    '2. 请学生认真完成周末作业，合理安排学习与休息时间；',
                    '3. 返校时请带齐学习及生活用品，按时到校，不得迟到。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'fj_month', cat: 'fangjia', name: '月假放假通知', title: tAbout('月假放假安排', false),
            salute: '各位家长、全体师生：',
            fields: [
                { key: 'd2', label: '住校生返校日期', type: 'date', def: function () { return addDaysYmd(2); } },
                { key: 't2', label: '住校生返校时间', type: 'time', def: '17:00' },
                { key: 'd3', label: '走读生返校上课日期', type: 'date', def: function () { return addDaysYmd(3); } },
                { key: 't3', label: '走读生到校时间', type: 'time', def: '07:30' }
            ],
            body: function (v) {
                return [
                    '经学校研究决定，现将本次月假放假安排通知如下：',
                    '一、返校安排：',
                    '1. 住校生：' + v.d2.cn + v.t2 + '前返校，当晚正常上晚自习；',
                    '2. 走读生：' + v.d3.cn + v.t3 + '前到校，正常上课。',
                    '二、注意事项：',
                    '1. 放假期间，请家长切实履行监护职责，注意学生交通、防溺水、防火及饮食卫生安全；',
                    '2. 请学生认真完成假期作业，合理安排作息，做到劳逸结合；',
                    '3. 返校时请带齐学习及生活用品，按时到校，不得迟到。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'fj_winter', cat: 'fangjia', name: '寒假放假通知', title: tAbout('寒假放假安排', false),
            salute: '尊敬的家长朋友们、亲爱的同学们：',
            fields: [
                { key: 'd1', label: '放假日期', type: 'date', def: todayYmd },
                { key: 'd4', label: '住校生返校日期', type: 'date', def: function () { return addDaysYmd(29); } },
                { key: 't4', label: '住校生返校时间', type: 'time', def: '17:00' },
                { key: 'd3', label: '走读生返校上课日期', type: 'date', def: function () { return addDaysYmd(30); } },
                { key: 't3', label: '走读生到校时间', type: 'time', def: '07:30' }
            ],
            body: function (v) {
                return [
                    '根据上级教育主管部门通知精神，结合我校实际，现将寒假放假有关事项通知如下：',
                    '一、放假时间：' + v.d1.cn + '正式放假。',
                    '二、返校安排：',
                    '1. 住校生：' + v.d4.cn + '' + v.t4 + '前返校报到，当晚正常上晚自习；',
                    '2. 走读生：' + v.d3.cn + '' + v.t3 + '前到校，正式上课。',
                    '三、假期要求：',
                    '1. 注意安全：遵守交通规则，注意防火、防电、防煤气中毒，不私自燃放烟花爆竹，不到结冰水面玩耍；',
                    '2. 认真完成寒假作业，坚持课外阅读，合理安排作息时间；',
                    '3. 不进入网吧、游戏厅等不适宜未成年人的场所，文明上网、健康生活；',
                    '4. 主动承担力所能及的家务劳动，尊敬长辈，传承中华传统美德。',
                    '祝各位同学假期愉快，祝各位家长新春快乐、阖家幸福！特此通知。'
                ];
            }
        },
        {
            id: 'fj_summer', cat: 'fangjia', name: '暑假放假通知', title: tAbout('暑假放假安排', false),
            salute: '尊敬的家长朋友们、亲爱的同学们：',
            fields: [
                { key: 'd1', label: '放假日期', type: 'date', def: todayYmd },
                { key: 'd4', label: '住校生返校日期', type: 'date', def: function () { return addDaysYmd(59); } },
                { key: 't4', label: '住校生返校时间', type: 'time', def: '17:00' },
                { key: 'd3', label: '走读生返校上课日期', type: 'date', def: function () { return addDaysYmd(60); } },
                { key: 't3', label: '走读生到校时间', type: 'time', def: '07:30' }
            ],
            body: function (v) {
                return [
                    '根据上级教育主管部门通知精神，结合我校实际，现将暑假放假有关事项通知如下：',
                    '一、放假时间：' + v.d1.cn + '正式放假。',
                    '二、返校安排：',
                    '1. 住校生：' + v.d4.cn + '' + v.t4 + '前返校报到，当晚正常上晚自习；',
                    '2. 走读生：' + v.d3.cn + '' + v.t3 + '前到校，正式上课。',
                    '三、假期要求：',
                    '1. 预防溺水：不到江河、湖泊、水库、池塘等危险水域游泳、玩耍，牢记防溺水“六不准”；',
                    '2. 注意交通、消防、食品卫生及防暑降温安全；',
                    '3. 认真完成暑假作业，坚持课外阅读与体育锻炼；',
                    '4. 合理安排假期生活，不参加无证违规培训，文明上网、健康生活。',
                    '祝各位同学度过一个安全、充实、愉快的暑假！特此通知。'
                ];
            }
        },
        { id: 'fj_newyear', cat: 'fangjia', name: '元旦放假通知', title: tAbout('元旦放假安排', false),
              salute: '各位家长、全体师生：', fields: fHolidayFields(3), body: holidayBodyBuilder('元旦') },
        { id: 'fj_qingming', cat: 'fangjia', name: '清明节放假通知', title: tAbout('清明节放假安排', false),
              salute: '各位家长、全体师生：', fields: fHolidayFields(3), body: holidayBodyBuilder('清明节') },
        { id: 'fj_labor', cat: 'fangjia', name: '五一放假通知', title: tAbout('“五一”国际劳动节放假安排', false),
              salute: '各位家长、全体师生：', fields: fHolidayFields(5), body: holidayBodyBuilder('“五一”国际劳动节') },
        {
            id: 'fj_water', cat: 'fangjia', name: '佤邦和平建设纪念日暨泼水节放假通知', title: tAbout('佤邦和平建设纪念日暨民族节日泼水节放假安排', false),
            salute: '各位家长、全体师生：',
            fields: fHolidayFields(3),
            body: function (v) {
                return [
                    '根据佤邦政府节假日安排的通知精神，结合我校实际，现将佤邦和平建设纪念日暨民族节日泼水节放假安排通知如下：',
                    '一、放假时间：' + v.d1.cn + '至' + v.d2.cn + '放假，共' + dayCount(v.d1.ymd, v.d2.ymd) + '天。',
                    '二、返校安排：',
                    '1. 住校生：' + v.d4.cn + '' + v.t4 + '前返校报到，当晚正常上晚自习；',
                    '2. 走读生：' + v.d3.cn + '' + v.t3 + '前到校，正常上课。',
                    '三、注意事项：',
                    '1. 泼水节是佤邦各族群众的重要传统节日，请师生尊重民族习俗，文明泼水、友善相待，不得向老人、儿童、孕妇及行车人员泼水；',
                    '2. 参加泼水活动时注意人身安全，不进入深水区域，不追逐打闹，防止拥挤踩踏；',
                    '3. 假期注意交通、饮食卫生及防火安全，合理安排作息，按时完成假期作业；',
                    '4. 请全体师生按时返校，正常上课。',
                    '特此通知。'
                ];
            }
        },
        { id: 'fj_midautumn', cat: 'fangjia', name: '中秋节放假通知', title: tAbout('中秋节放假安排', false),
              salute: '各位家长、全体师生：', fields: fHolidayFields(3), body: holidayBodyBuilder('中秋节') },
        {
            id: 'fj_newrice', cat: 'fangjia', name: '佤族新米节放假通知', title: tAbout('佤族新米节放假安排', false),
            salute: '各位家长、全体师生：',
            fields: fHolidayFields(3),
            body: function (v) {
                return [
                    '根据佤邦教育主管部门节假日安排的通知精神，结合我校实际，现将佤族新米节放假安排通知如下：',
                    '一、放假时间：' + v.d1.cn + '至' + v.d2.cn + '放假，共' + dayCount(v.d1.ymd, v.d2.ymd) + '天。',
                    '二、返校安排：',
                    '1. 住校生：' + v.d4.cn + '' + v.t4 + '前返校报到，当晚正常上晚自习；',
                    '2. 走读生：' + v.d3.cn + '' + v.t3 + '前到校，正常上课。',
                    '三、注意事项：',
                    '1. 新米节是佤族庆丰收、敬祖先的传统节日，请家长引导孩子了解并尊重民族传统习俗，积极参与村寨庆祝活动；',
                    '2. 假期注意交通、饮食卫生及防火安全，不燃放烟花爆竹，不擅自下河游泳；',
                    '3. 请学生合理安排作息，按时完成假期作业；',
                    '4. 请全体师生按时返校，正常上课。',
                    '特此通知。'
                ];
            }
        },

        /* ========== 会议类 ========== */
        {
            id: 'hy_week', cat: 'huiyi', name: '周例会通知', title: tAbout('召开周工作例会', false),
            salute: '各处室、全体教职工：',
            fields: [fMeetingDate(), fMeetingTime('16:10'), fMeetingLoc()],
            body: function (v) {
                return [
                    '经研究，定于' + v.d1.cn + '' + v.t1 + '在' + v.loc + '召开本周工作例会。',
                    '会议内容：',
                    '一、各处室总结上周工作完成情况；',
                    '二、安排部署本周重点工作。',
                    '请全体教职工提前10分钟入场，按时参会。如有特殊情况不能到会，请提前向学校办公室履行请假手续。特此通知。'
                ];
            }
        },
        {
            id: 'hy_month', cat: 'huiyi', name: '月例会通知', title: tAbout('召开月度工作会议', false),
            salute: '各处室、全体教职工：',
            fields: [fMeetingDate(), fMeetingTime('16:10'), fMeetingLoc()],
            body: function (v) {
                return [
                    '经研究，定于' + v.d1.cn + '' + v.t1 + '在' + v.loc + '召开月度工作会议，总结本月工作，安排部署下月重点工作。',
                    '请各处室提前准备好工作汇报材料，全体教职工按时参会，不得缺席。特此通知。'
                ];
            }
        },
        {
            id: 'hy_midterm', cat: 'huiyi', name: '期中总结会议通知', title: tAbout('召开期中工作总结会议', false),
            salute: '各处室、各年级、全体教职工：',
            fields: [fMeetingDate(), fMeetingTime('16:10'), fMeetingLoc()],
            body: function (v) {
                return [
                    '本学期期中考试已圆满结束。为全面总结前半学期教育教学工作，认真分析存在的问题，明确后半学期努力方向，经研究，定于' + v.d1.cn + '' + v.t1 + '在' + v.loc + '召开期中工作总结会议。',
                    '请各年级组、各学科组认真做好期中质量分析，准备好总结发言材料。全体教职工按时参会，不得缺席。特此通知。'
                ];
            }
        },
        {
            id: 'hy_final', cat: 'huiyi', name: '期末总结会议通知', title: tAbout('召开期末工作总结会议', false),
            salute: '各处室、各年级、全体教职工：',
            fields: [fMeetingDate(), fMeetingTime('16:10'), fMeetingLoc()],
            body: function (v) {
                return [
                    '本学期各项工作即将结束。为全面总结本学期工作，表彰先进，部署假期及新学期开学准备工作，经研究，定于' + v.d1.cn + '' + v.t1 + '在' + v.loc + '召开期末工作总结会议。',
                    '请各处室、各年级组提前做好书面工作总结，并于会前交学校办公室。全体教职工按时参会，不得缺席。特此通知。'
                ];
            }
        },
        {
            id: 'hy_all', cat: 'huiyi', name: '全体教职工大会通知', title: tAbout('召开全体教职工大会', false),
            salute: '全体教职工：',
            fields: [fMeetingDate(), fMeetingTime('16:10'), fMeetingLoc(), { key: 'theme', label: '会议主题（可空）', type: 'text', def: '' }],
            body: function (v) {
                return [
                    '经学校研究决定，定于' + v.d1.cn + '' + v.t1 + '在' + v.loc + '召开全体教职工大会' + (v.theme ? '，会议主题：' + v.theme + '。' : '。'),
                    '请全体教职工提前10分钟入场，按时参会，会议期间请将手机调至静音。如有特殊情况不能到会，请提前向学校办公室请假。特此通知。'
                ];
            }
        },
        {
            id: 'hy_bzr', cat: 'huiyi', name: '班主任会议通知', title: tAbout('召开班主任工作会议', false),
            salute: '各年级组、各位班主任：',
            fields: [fMeetingDate(), fMeetingTime('16:10'), fMeetingLoc()],
            body: function (v) {
                return [
                    '为进一步加强班级管理，落实学校各项工作要求，经研究，定于' + v.d1.cn + '' + v.t1 + '在' + v.loc + '召开班主任工作会议。',
                    '会议内容：',
                    '一、总结近期班级管理工作；',
                    '二、部署下一阶段班级管理重点任务。',
                    '请各年级组长、全体班主任按时参会，做好交流发言准备。特此通知。'
                ];
            }
        },
        {
            id: 'hy_jiaoyan', cat: 'huiyi', name: '教研活动通知', title: tAbout('开展教研活动', false),
            salute: '各教研组、全体教师：',
            fields: [
                { key: 'subject', label: '学科', type: 'text', def: '语文' },
                { key: 'theme', label: '教研主题', type: 'text', def: '课堂教学研讨' },
                fMeetingDate(), { key: 't1', label: '时间', type: 'time', def: '15:00' }, fMeetingLoc()
            ],
            body: function (v) {
                return [
                    '为深化课堂教学改革，促进教师专业成长，经研究，定于' + v.d1.cn + '' + v.t1 + '在' + v.loc + '开展' + v.subject + '学科教研活动，活动主题：' + v.theme + '。',
                    '请' + v.subject + '学科全体教师按时参加，做好听课、评课准备；欢迎其他学科教师观摩学习。特此通知。'
                ];
            }
        },

        /* ========== 考试类 ========== */
        {
            id: 'ks_midterm', cat: 'kaoshi', name: '期中考试通知',
            title: function (v) { return '关于' + termDocCN(v.term) + '期中质量检测考试安排的通知'; },
            salute: '全体师生及家长：',
            fields: [
                { key: 'term', label: '学期名称', type: 'text', def: currentTermName },
                { key: 'd1', label: '考试开始日期', type: 'date', def: function () { return addDaysYmd(4); } },
                { key: 'd2', label: '考试结束日期', type: 'date', def: function () { return addDaysYmd(6); } },
                { key: 'plan', label: '考试科目及时间安排表（单元格内换行用“；”，列用“|”分隔）', type: 'textarea', def: midtermPlanDef },
                { key: 'invig', label: '在正文中附加考场监考表（数据取自「安排监考」）', type: 'checkbox', def: '', wide: true }
            ],
            body: function (v) {
                var withInvig = String(v.invig || '') === '1';
                var arr = [
                    '根据学校' + termDocCN(v.term) + '教学工作安排，现将期中质量检测考试有关事项通知如下：',
                    '一、考试时间（中国时间）',
                    v.d1.cn + '至' + v.d2.cn + '，共' + dayCount(v.d1.ymd, v.d2.ymd) + '天。',
                    '考试科目及具体时间安排如下：'
                ];
                arr = arr.concat(String(v.plan || '').split('\n'));
                if (withInvig) {
                    arr.push('二、监考安排');
                    arr.push('本次考试考场及监考教师安排如下：');
                    arr = invigTableArr(arr, '期中');
                    arr.push('（一）监考教师须于每场考试前二十分钟到教务处报到，领取试卷及考场用品，核对考试科目、场次和试卷份数。');
                    arr.push('（二）考前十分钟进入考场，组织考生有序入场，核对考生信息，清点人数，检查考场环境，发现问题及时报告教务处。');
                    arr.push('（三）考试期间不得擅自离岗、串场或使用手机等通讯工具；发现考生违纪舞弊行为，应及时制止、如实记录并报告教务处。');
                    arr.push(examEndText('期中', '教务处'));
                }
                var readTxt = readQuestionText();
                var notes = [
                    '（一）监考要求',
                    withInvig
                        ? '监考教师须严格履行本通知第二部分所列监考职责，按时到岗，不得迟到、缺监。'
                        : '监考教师须提前十五分钟到达考场，做好考前准备工作；' + examEndShort('期中') + '。',
                    '（二）学生要求',
                    '考生须于考前十分钟进入考场，按指定座位就座；严格遵守考场纪律，服从监考教师安排。'
                ];
                if (readTxt) notes.push('（三）低年级读题要求', readTxt);
                notes.push((readTxt ? '（四）' : '（三）') + '考试纪律');
                notes.push('期中质量检测期间，学生一律不予请假，以免缺考相应科目。');
                return arr.concat([
                    (withInvig ? '三' : '二') + '、考试形式',
                    '（一）所有科目均采用闭卷笔试形式。',
                    '（二）考试试卷由学校教务处统一命制。',
                    (withInvig ? '四' : '三') + '、注意事项'
                ]).concat(notes).concat([
                    '请各班级认真组织学生做好考前准备工作，确保考试工作规范有序。',
                    '特此通知。'
                ]);
            }
        },
        {
            id: 'ks_final', cat: 'kaoshi', name: '期末考试通知',
            title: function (v) { return '关于' + termDocCN(v.term) + '期末质量检测考试安排的通知'; },
            salute: '全体师生及家长：',
            fields: [
                { key: 'term', label: '学期名称', type: 'text', def: currentTermName },
                { key: 'd1', label: '考试开始日期', type: 'date', def: function () { return addDaysYmd(21); } },
                { key: 'd2', label: '考试结束日期', type: 'date', def: function () { return addDaysYmd(23); } },
                { key: 'plan', label: '考试科目及时间安排表（单元格内换行用“；”，列用“|”分隔）', type: 'textarea', def: finalPlanDef },
                { key: 'invig', label: '在正文中附加考场监考表（数据取自「安排监考」）', type: 'checkbox', def: '', wide: true }
            ],
            body: function (v) {
                var withInvig = String(v.invig || '') === '1';
                var arr = [
                    '根据学校' + termDocCN(v.term) + '教学工作安排，现将期末质量检测考试有关事项通知如下：',
                    '一、考试时间（中国时间）',
                    v.d1.cn + '至' + v.d2.cn + '，共' + dayCount(v.d1.ymd, v.d2.ymd) + '天。',
                    '考试科目及具体时间安排如下：'
                ];
                arr = arr.concat(String(v.plan || '').split('\n'));
                if (withInvig) {
                    arr.push('二、监考安排');
                    arr.push('本次考试考场及监考教师安排如下：');
                    arr = invigTableArr(arr, '期末');
                    arr.push('（一）监考教师须于每场考试前二十分钟到教务处报到，领取试卷及考场用品，核对考试科目、场次和试卷份数。');
                    arr.push('（二）考前十分钟进入考场，组织考生有序入场，核对考生信息，清点人数，检查考场环境，发现问题及时报告教务处。');
                    arr.push('（三）考试期间不得擅自离岗、串场或使用手机等通讯工具；发现考生违纪舞弊行为，应及时制止、如实记录并报告教务处。');
                    arr.push(examEndText('期末', '教务处'));
                }
                var readTxt = readQuestionText();
                var notes = [
                    '（一）监考要求',
                    withInvig
                        ? '监考教师须严格履行本通知第二部分所列监考职责，按时到岗，不得迟到、缺监。'
                        : '监考教师须提前十五分钟到达考场，做好考前准备工作；' + examEndShort('期末') + '。',
                    '（二）学生要求',
                    '考生须于考前十分钟进入考场，按指定座位就座；严格遵守考场纪律，服从监考教师安排。'
                ];
                if (readTxt) notes.push('（三）低年级读题要求', readTxt);
                notes.push((readTxt ? '（四）' : '（三）') + '考试纪律');
                notes.push('期末质量检测期间，学生一律不予请假，以免缺考相应科目。');
                return arr.concat([
                    (withInvig ? '三' : '二') + '、考试形式',
                    '（一）所有科目均采用闭卷笔试形式。',
                    '（二）考试试卷由上级教育主管部门统一命题、统一分发，学校按规定做好试卷保管和分发工作。',
                    (withInvig ? '四' : '三') + '、注意事项'
                ]).concat(notes).concat([
                    '请各班级认真组织学生做好考前复习和准备工作，确保考试工作规范有序。',
                    '特此通知。'
                ]);
            }
        },
        {
            id: 'ks_month', cat: 'kaoshi', name: '月考通知', title: tAbout('月考安排'),
            salute: '各处室、各年级、全体师生：',
            fields: [
                { key: 'month', label: '考试月份', type: 'text', def: currentMonthCN },
                { key: 'grade', label: '考试年级', type: 'text', def: '全校各年级' },
                { key: 'd1', label: '考试日期', type: 'date', def: function () { return addDaysYmd(5); } },
                { key: 'd2', label: '考试结束日期', type: 'date', def: function () { return addDaysYmd(6); } }
            ],
            body: function (v) {
                var readTxt = readQuestionText();
                return [
                    '为及时掌握学生学习情况，检验阶段性教学效果，经研究，决定组织' + v.month + '月考。现将有关事项通知如下：',
                    '一、考试时间：' + v.d1.cn + '至' + v.d2.cn + '。',
                    '二、考试年级：' + v.grade + '。',
                    '三、考试科目：按各年级教学进度命题，具体安排见年级组通知。',
                    '四、请各班主任做好考场布置和学生考风考纪教育，监考教师按时到岗、认真履职。' + (readTxt ? '低年级读题要求：' + readTxt : ''),
                    '五、考试结束后，请各学科组及时阅卷，并将成绩及质量分析报教务处。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'ks_kaowu', cat: 'kaoshi', name: '监考安排通知',
            title: function (v) {
                var term = (v && v.term) ? v.term : currentTermName();
                return '关于做好' + termDocCN(term) + ((v && v.examName) ? v.examName : '') + '监考工作的通知';
            },
            salute: '各年级组、各教研组，全体监考教师：',
            fields: [
                { key: 'term', label: '学期名称', type: 'text', def: systemTermName },
                { key: 'examName', label: '考试名称', type: 'select', options: examTypeNames, def: function () {
                    var a = examTypeNames();
                    return a.indexOf('期中考试') >= 0 ? '期中考试' : a[0];
                } },
                { key: 'd1', label: '监考日期', type: 'date', def: function () { return addDaysYmd(7); } },
                { key: 't1', label: '到岗时间', type: 'time', def: '07:50' },
                { key: 'loc', label: '报到地点', type: 'text', def: '教务处' },
                { key: 'invig', label: '在正文中附加考场监考表（数据取自「安排监考」）', type: 'checkbox', def: '', wide: true }
            ],
            body: function (v) {
                var readTxt = readQuestionText();
                var arr = [
                    '为切实做好我校' + termDocCN(v.term) + v.examName + '监考工作，进一步规范考试组织管理，严肃考风考纪，确保考试安全、规范、有序进行，现将有关事项通知如下：',
                    '一、考试时间',
                    '本次考试定于' + v.d1.cn + '起进行，具体考试场次及科目以教务处考试安排为准。请各位监考教师提前了解本人监考场次，按时到岗。',
                    '二、监考安排'
                ];
                if (String(v.invig || '') === '1') {
                    arr.push('本次考试考场及监考教师安排如下：');
                    arr = invigTableArr(arr, v.examName);
                } else {
                    arr.push('本次考试监考任务已安排到人。具体考场、监考教师及场外监考人员安排，可到教务处查询，或查看《' + termDocCN(v.term) + v.examName + '监考安排表》。');
                }
                return arr.concat([
                    '三、到岗要求',
                    '（一）监考教师须于每场考试开始前二十分钟到达' + v.loc + '报到，领取试卷及考场用品，核对考试科目、场次和试卷份数。',
                    '（二）考前十分钟进入考场，组织考生有序入场，核对考生信息，清点人数，检查考场环境及桌凳、照明等情况，发现问题及时报告。',
                    '四、监考职责',
                    '（一）监考期间须坚守岗位，不得擅自离开考场，不得串场，不得使用手机等通讯工具，不得做与监考无关的事情。',
                    '（二）严格执行考场纪律，发现考生违纪舞弊行为，应当及时制止、如实记录并报告' + v.loc + '。',
                    '（三）不得对试题内容作任何解释，考生对试题文字印刷不清之处提出询问时应当众答复' + (readTxt ? '；' + readTxt : '。'),
                    examEndText(v.examName, v.loc),
                    '五、请假与调换',
                    '监考教师因病因事不能按时监考的，须提前向教务处书面请假，经批准后由教务处统一安排替换人员，不得私自找人代监。',
                    '六、纪律要求',
                    '监考工作是教师年度考核的重要内容。对无故缺监、迟到、擅离考场、监考不力等行为，学校将予以通报批评，并按照有关规定处理。',
                    '特此通知。'
                ]);
            }
        },
        {
            id: 'ks_gaijuan', cat: 'kaoshi', name: '批改（阅卷）安排通知',
            title: function (v) {
                var term = (v && v.term) ? v.term : currentTermName();
                return '关于做好' + termDocCN(term) + ((v && v.examName) ? v.examName : '') + '阅卷工作的通知';
            },
            salute: '各学科组、各年级组，全体阅卷教师：',
            fields: [
                { key: 'term', label: '学期名称', type: 'text', def: currentTermName },
                { key: 'examName', label: '考试名称', type: 'text', def: '期中考试' },
                { key: 'd1', label: '阅卷开始日期', type: 'date', def: function () { return addDaysYmd(2); } },
                { key: 'd2', label: '阅卷结束日期', type: 'date', def: function () { return addDaysYmd(3); } },
                { key: 't1', label: '每日开始时间', type: 'time', def: '08:30' },
                { key: 'loc', label: '阅卷地点', type: 'text', def: '办公室' },
                { key: 'rate', label: '组长抽检比例（%）', type: 'text', def: '20' },
                { key: 'grading', label: '在正文中附加阅卷安排表（数据取自「批改管理」）', type: 'checkbox', def: '', wide: true }
            ],
            body: function (v) {
                var rate = String(v.rate || '').replace(/[^0-9.]/g, '') || '20';
                var withTable = String(v.grading || '') === '1';
                var dayRange = (v.d1.ymd === v.d2.ymd) ? v.d1.cn : (v.d1.cn + '至' + v.d2.cn);
                var arr = [
                    '为做好我校' + termDocCN(v.term) + v.examName + '阅卷工作，统一评分标准，确保成绩客观、公正、准确，现将有关事项通知如下：',
                    '一、阅卷时间及地点',
                    '本次阅卷定于' + dayRange + '进行，每日' + v.t1 + '开始，地点设在' + v.loc + '。试卷一律不得带离阅卷地点。',
                    '二、阅卷安排'
                ];
                if (withTable) {
                    arr.push('本次阅卷按中文类、缅文/英文类、佤文类分组，同学科类合并为批改组，组内任务按班级均分、落实到人，具体安排如下：');
                    arr = gradingTableArr(arr, v.examName);
                } else {
                    arr.push('本次阅卷按中文类、缅文/英文类、佤文类分组，同学科类合并为批改组，组内任务按班级均分、落实到人。具体安排详见《' + termDocCN(v.term) + v.examName + '阅卷安排表》。');
                }
                return arr.concat([
                    '三、阅卷要求',
                    '（一）统一标准。阅卷前由学科组长组织学习参考答案和评分标准，先行试评，统一尺度，做到给分有理、扣分有据。',
                    '（二）整卷负责。同一班级同一学科的试卷由一位教师整卷批改，不得转交他人；同一教师只在一个文种组内阅卷，不得批改本人任教班级的试卷。',
                    '（三）复核把关。复核人由学科组长和该班该学科任课教师担任。批改完成后提交复核，合格的通过；有问题的注明理由打回，修改后重新提交复核，复核通过后方为完成。',
                    '（四）组长抽检。阅卷结束后，学科组长按不低于' + rate + '%的比例抽检，重点核查高分卷、低分卷和有争议的试卷，抽检情况登记备查。',
                    '（五）规范记分。一律使用红色钢笔或签字笔批改，在题首处记分；分数更正的，由阅卷教师在更正处签名并注明日期，严禁涂改、代签。',
                    '四、成绩报送',
                    '成绩录入两人一组，一人读分、一人录入，交换核对后经学科组长审核签字报教务处；阅卷结束后三个工作日内完成试卷质量分析并报送。考试成绩按规定公示，不得按成绩分班、编排座位或对学生作不当评价。',
                    '五、纪律要求',
                    '阅卷教师须按时到岗，阅卷及复核工作须于' + v.d2.cn + '前完成。因病因事不能参加的，须提前向教务处书面请假，由教务处统一调整，不得私自找人代批。严守保密纪律，不得泄露试题、答案和尚未公布的成绩。阅卷工作纳入教师年度考核，对无故缺席、漏批错批、擅自改动分数等行为，学校将通报批评并按规定处理。',
                    '特此通知。'
                ]);
            }
        },
        {
            id: 'ks_room', cat: 'kaoshi', name: '考场布置通知', title: tAbout('做好考场布置与检查工作', false),
            salute: '各年级组、各班主任：',
            fields: [
                { key: 'examName', label: '考试名称', type: 'text', def: '期中考试' },
                { key: 'd1', label: '布置完成日期', type: 'date', def: function () { return addDaysYmd(6); } },
                { key: 'd2', label: '检查验收日期', type: 'date', def: function () { return addDaysYmd(6); } },
                { key: 't1', label: '检查时间', type: 'time', def: '16:00' }
            ],
            body: function (v) {
                return [
                    '为做好' + v.examName + '考场准备工作，营造规范、整洁的考试环境，现将考场布置与检查有关事项通知如下：',
                    '一、布置时间：请各班于' + v.d1.cn + '放学前完成考场布置。',
                    '二、布置要求：',
                    '1. 考场实行单人单桌，桌口朝前，桌凳摆放整齐、间距符合要求；',
                    '2. 桌面、抽屉清空，墙面张贴物、标语一并清除；',
                    '3. 按统一要求张贴考场标志、座位号，座位号与考生名单一致；',
                    '4. 打扫考场卫生，保持地面、门窗、黑板整洁，黑板擦净；',
                    '5. 考试期间考场封闭管理，书包及学习资料统一存放于指定区域。',
                    '三、检查验收：学校将于' + v.d2.cn + '' + v.t1 + '组织检查验收，不合格的须立即整改。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'ks_makeup', cat: 'kaoshi', name: '补考通知', title: tAbout('组织补考工作', false),
            salute: '各年级组、相关班主任及学生：',
            fields: [
                { key: 'examName', label: '补考对应考试', type: 'text', def: '期末考试' },
                { key: 'scope', label: '补考对象', type: 'text', def: '缺考、缓考及成绩不合格学生' },
                { key: 'd1', label: '补考日期', type: 'date', def: function () { return addDaysYmd(10); } },
                { key: 't1', label: '补考时间', type: 'time', def: '14:00' },
                { key: 'loc', label: '补考地点', type: 'text', def: '学校教务处' }
            ],
            body: function (v) {
                return [
                    '根据学校教学管理有关规定，经研究，决定组织' + v.examName + '补考。现将有关事项通知如下：',
                    '一、补考对象：' + v.scope + '。',
                    '二、补考时间：' + v.d1.cn + '' + v.t1 + '。',
                    '三、补考地点：' + v.loc + '。',
                    '四、请相关班主任于补考前将补考学生名单报教务处，并通知学生按时参加补考；无故不参加补考的，视为自动放弃。',
                    '五、补考学生须携带学生证，严格遵守考场纪律。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'ks_contest', cat: 'kaoshi', name: '学科竞赛通知', title: tAbout('举办学科知识竞赛', false),
            salute: '各年级组、各学科组、全体学生：',
            fields: [
                { key: 'name', label: '竞赛名称', type: 'text', def: '学科知识竞赛' },
                { key: 'subject', label: '竞赛学科', type: 'text', def: '数学' },
                { key: 'scope', label: '参赛对象', type: 'text', def: '各年级推荐学生' },
                { key: 'd1', label: '竞赛日期', type: 'date', def: function () { return addDaysYmd(15); } },
                { key: 't1', label: '竞赛时间', type: 'time', def: '14:30' },
                { key: 'loc', label: '竞赛地点', type: 'text', def: '学校多功能教室' }
            ],
            body: function (v) {
                return [
                    '为激发学生学习兴趣，拓展学科素养，经研究，决定举办' + v.name + '。现将有关事项通知如下：',
                    '一、竞赛学科：' + v.subject + '。',
                    '二、参赛对象：' + v.scope + '。',
                    '三、竞赛时间：' + v.d1.cn + '' + v.t1 + '。',
                    '四、竞赛地点：' + v.loc + '。',
                    '五、请各年级组、各学科组认真组织选拔，于竞赛前将参赛名单报教务处；参赛学生须提前10分钟入场，遵守赛场纪律。',
                    '六、竞赛设一、二、三等奖若干名，学校予以表彰。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'ks_academic', cat: 'kaoshi', name: '学业水平考试通知', title: tAbout('做好学业水平考试工作'),
            salute: '各年级组、相关班主任及考生：',
            fields: [
                { key: 'name', label: '考试名称', type: 'text', def: '学业水平合格性考试' },
                { key: 'scope', label: '参考年级', type: 'text', def: '高二年级' },
                { key: 'd1', label: '考试开始日期', type: 'date', def: function () { return addDaysYmd(20); } },
                { key: 'd2', label: '考试结束日期', type: 'date', def: function () { return addDaysYmd(22); } },
                { key: 'loc', label: '考点', type: 'text', def: '本校考点' }
            ],
            body: function (v) {
                return [
                    '根据上级教育主管部门统一安排，现将' + v.name + '有关事项通知如下：',
                    '一、考试时间：' + v.d1.cn + '至' + v.d2.cn + '。',
                    '二、参考年级：' + v.scope + '。',
                    '三、考点：' + v.loc + '，具体考场及座位以准考证为准。',
                    '四、注意事项：',
                    '1. 考生须携带准考证和有效身份证件按时入场，开考15分钟后不得进入考场；',
                    '2. 严禁携带手机、智能手表等电子设备及与考试无关的物品进入考场；',
                    '3. 请相关班主任提前做好考生诚信教育和考前动员，核实考生信息；',
                    '4. 考生须严格遵守考场纪律，违纪舞弊者按有关规定严肃处理。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'ks_score', cat: 'kaoshi', name: '成绩公布通知', title: tAbout('公布考试成绩', false),
            salute: '各位家长、全体同学：',
            fields: [
                { key: 'term', label: '学期名称', type: 'text', def: currentTermName },
                { key: 'examName', label: '考试名称', type: 'text', def: '期末考试' },
                { key: 'd1', label: '成绩公布日期', type: 'date', def: function () { return addDaysYmd(5); } },
                { key: 'method', label: '查询方式', type: 'text', def: '由班主任统一发放成绩单' }
            ],
            body: function (v) {
                return [
                    '我校' + v.term + v.examName + '阅卷及成绩统计工作已完成，现将成绩公布有关事项通知如下：',
                    '一、公布时间：' + v.d1.cn + '。',
                    '二、查询方式：' + v.method + '。',
                    '三、如对成绩有异议，请于成绩公布之日起3个工作日内向教务处提出书面复核申请，逾期不再受理。',
                    '四、请家长结合成绩情况，与孩子共同分析得失，合理安排假期学习与生活。',
                    '特此通知。'
                ];
            }
        },

        /* ========== 收费类 ========== */
        {
            id: 'kx_feestd', cat: 'shoufei', name: '开学收费标准公示', title: tAbout('公示开学收费项目及标准'),
            salute: '尊敬的家长朋友们：',
            fields: [
                { key: 'term', label: '学期名称', type: 'text', def: currentTermName },
                { key: 'items', label: '收费项目及标准（每行一条）', type: 'textarea', def: function () {
                    return [
                        '1. 学费：每生800元/学期；',
                        '2. 伙食费：按学校公示标准收取；',
                        '3. 校服费：每套120元（自愿征订）；',
                        '4. 住宿费：按学校核定标准收取（住校生）。'
                    ].join('\n');
                } },
                { key: 'd1', label: '缴费开始日期', type: 'date', def: todayYmd },
                { key: 'd2', label: '缴费截止日期', type: 'date', def: function () { return addDaysYmd(7); } },
                { key: 'method', label: '缴费方式', type: 'text', def: '以现金或微信方式交至学校财务处' },
                { key: 'phone', label: '收费监督电话', type: 'text', def: '' }
            ],
            body: function (v) {
                var out = [
                    '根据上级教育主管部门关于规范教育收费行为的要求，学校严格执行教育收费公示制度，坚持“未经公示不得收费”原则。现将' + v.term + '收费项目及标准公示如下：',
                    '一、收费项目及标准：'
                ];
                String(v.items || '').split('\n').forEach(function (s) {
                    if (s.trim()) out.push(s.trim());
                });
                out.push(
                    '二、缴费时间：' + v.d1.cn + '至' + v.d2.cn + '。',
                    '三、缴费方式：' + v.method + '。',
                    '四、监督与说明：',
                    '1. 凡未经公示或与公示内容不符的收费，家长有权拒交；',
                    '2. 缴费后请妥善保管缴费凭证；',
                    v.phone ? ('3. 收费监督电话：' + v.phone + '。') : '3. 如对收费有疑问，请及时与学校财务处联系。',
                    '感谢各位家长对学校工作的理解与支持！特此通知。'
                );
                return out;
            }
        },
        {
            id: 'sf_meal', cat: 'shoufei', name: '伙食费缴费通知', title: tAbout('缴纳伙食费'),
            salute: '尊敬的家长朋友们：',
            fields: [
                { key: 'month', label: '缴费月份', type: 'text', def: currentMonthCN },
                { key: 'd1', label: '缴费开始日期', type: 'date', def: todayYmd },
                { key: 'd2', label: '缴费截止日期', type: 'date', def: function () { return addDaysYmd(7); } },
                { key: 'std', label: '伙食费标准（每行一条）', type: 'textarea', def: mealStdDef },
                { key: 'method', label: '缴费方式', type: 'text', def: '以现金或微信方式交至学校财务处' }
            ],
            body: function (v) {
                var out = [
                    '为保障学生在校正常就餐，现将' + v.month + '伙食费缴费有关事项通知如下：',
                    '一、收费标准：'
                ];
                String(v.std || '').split('\n').forEach(function (s) {
                    if (s.trim()) out.push(s.trim());
                });
                out.push(
                    '二、缴费时间：' + v.d1.cn + '至' + v.d2.cn + '。',
                    '三、缴费方式：' + v.method + '。',
                    '四、温馨提示：',
                    '1. 请家长按时足额缴费，以便食堂统一安排就餐；',
                    '2. 缴费后请妥善保管缴费凭证。',
                    '感谢各位家长对学校工作的理解与支持！特此通知。'
                );
                return out;
            }
        },
        {
            id: 'sf_miscfee', cat: 'shoufei', name: '学杂费缴费通知', title: tAbout('缴纳学杂费'),
            salute: '尊敬的家长朋友们：',
            fields: [
                { key: 'term', label: '学期名称', type: 'text', def: currentTermName },
                { key: 'd1', label: '缴费截止日期', type: 'date', def: function () { return addDaysYmd(7); } },
                { key: 'method', label: '缴费方式', type: 'text', def: '以现金或微信方式交至学校财务处' }
            ],
            body: function (v) {
                return [
                    '经核查，我校尚有部分学生' + v.term + '学杂费未缴清。为便于学校统筹安排教育教学工作，现将学杂费缴费有关事项通知如下：',
                    '一、缴费对象：' + v.term + '学杂费尚未缴清的学生。',
                    '二、缴费时间：请于' + v.d1.cn + '前办理。',
                    '三、缴费方式：' + v.method + '。',
                    '四、注意事项：请家长及时核对缴费情况，缴费后妥善保管缴费凭证；如有疑问，请及时与班主任或学校财务处联系。',
                    '感谢各位家长对学校工作的理解与支持！特此通知。'
                ];
            }
        },
        {
            id: 'sf_uniform', cat: 'shoufei', name: '校服费缴费通知', title: tAbout('统一征订校服'),
            salute: '尊敬的家长朋友们：',
            fields: [
                { key: 'amount', label: '校服费用（元/套）', type: 'number', def: '120' },
                { key: 'd2', label: '缴费截止日期', type: 'date', def: function () { return addDaysYmd(7); } }
            ],
            body: function (v) {
                return [
                    '为统一学生着装，展现学校良好精神风貌，经研究，学校决定为学生统一征订校服。现将有关事项通知如下：',
                    '一、校服费用：每套' + v.amount + '元。',
                    '二、缴费时间：请于' + v.d2.cn + '前交至学校财务处。',
                    '三、请家长配合填写校服尺码登记表，确保尺码合身。',
                    '感谢各位家长的支持与配合！特此通知。'
                ];
            }
        },

        /* ========== 活动类 ========== */
        {
            id: 'hd_ptm', cat: 'huodong', name: '家长会通知', title: tAbout('召开家长会', false),
            salute: '尊敬的家长朋友们：',
            fields: [
                { key: 'scope', label: '会议范围', type: 'text', def: '全校' },
                fMeetingDate(), { key: 't1', label: '时间', type: 'time', def: '14:30' },
                { key: 'loc', label: '地点', type: 'text', def: '各班教室' }
            ],
            body: function (v) {
                return [
                    '为进一步加强家校沟通，形成教育合力，共同促进学生健康成长，学校定于' + v.d1.cn + '' + v.t1 + '召开' + v.scope + '家长会，地点：' + v.loc + '。',
                    '请您提前安排好工作，按时到会。参会期间请将手机调至静音，遵守会场秩序；校园内请勿吸烟，注意保持环境卫生。',
                    '您的到来就是对孩子最大的鼓励，期待您的光临！特此通知。'
                ];
            }
        },
        {
            id: 'hd_sports', cat: 'huodong', name: '运动会通知', title: tAbout('举办运动会', false),
            salute: '各处室、各年级、全体师生：',
            fields: [
                { key: 'name', label: '运动会名称', type: 'text', def: '秋季田径运动会' },
                fMeetingDate(), { key: 't1', label: '时间', type: 'time', def: '08:00' },
                { key: 'loc', label: '地点', type: 'text', def: '学校运动场' }
            ],
            body: function (v) {
                return [
                    '为全面推进素质教育，增强学生体质，丰富校园文化生活，学校定于' + v.d1.cn + '' + v.t1 + '在' + v.loc + '举办' + v.name + '。',
                    '请各班主任认真组织本班学生报名参赛、文明观赛；全体运动员遵守比赛规则，服从裁判安排；全体师生注意安全，保持场地卫生。',
                    '如遇恶劣天气，运动会顺延，具体时间另行通知。特此通知。'
                ];
            }
        },
        {
            id: 'hd_drill', cat: 'huodong', name: '安全疏散演练通知', title: tAbout('开展安全应急疏散演练', false),
            salute: '各处室、全体师生：',
            fields: [fMeetingDate(), fMeetingTime('10:00'), { key: 'loc', label: '集合地点', type: 'text', def: '学校操场' }],
            body: function (v) {
                return [
                    '为进一步增强师生安全意识，提高应急避险和自救互救能力，学校定于' + v.d1.cn + '' + v.t1 + '开展安全应急疏散演练。',
                    '演练信号发出后，请各班学生在班主任及任课教师的组织下，按照预定疏散路线快速、有序撤离至' + v.loc + '集合，全程听从指挥，不拥挤、不推搡、不喧哗。',
                    '请各班提前对学生进行安全教育，明确疏散路线和集合位置。特此通知。'
                ];
            }
        },
        {
            id: 'hd_flag', cat: 'huodong', name: '升旗仪式通知', title: tAbout('举行升旗仪式', false),
            salute: '全体师生：',
            fields: [fMeetingDate(), { key: 't1', label: '时间', type: 'time', def: '07:50' }, { key: 'loc', label: '地点', type: 'text', def: '学校操场' }],
            body: function (v) {
                return [
                    '学校定于' + v.d1.cn + '' + v.t1 + '在' + v.loc + '举行升旗仪式。',
                    '请全体师生按时到场，列队整齐，肃立致敬。升旗过程中，少先队员行队礼，其余师生行注目礼。',
                    '请各班提前组织学生有序入场。特此通知。'
                ];
            }
        },

        /* ========== 其他 ========== */
        {
            id: 'qt_tiaoke', cat: 'qita', name: '调课通知', title: tAbout('调课', false),
            salute: '全体师生：',
            fields: [
                { key: 'reason', label: '调课原因', type: 'text', def: '工作需要' },
                { key: 'd1', label: '原上课日期', type: 'date', def: todayYmd },
                { key: 'd2', label: '调至日期', type: 'date', def: function () { return addDaysYmd(1); } }
            ],
            body: function (v) {
                return [
                    '因' + v.reason + '，经学校研究决定：' + v.d1.cn + '的课程调整至' + v.d2.cn + '进行，其他课程安排不变。',
                    '请全体师生相互转告，按时到课。特此通知。'
                ];
            }
        },
        {
            id: 'qt_common', cat: 'qita', name: '通用通知（自由编辑）', title: tAbout('有关事项', false),
            salute: '',
            fields: [],
            body: function () { return ['（请在此处输入通知正文内容）']; }
        },

        /* ========== 教务类 ========== */
        {
            id: 'jw_inspect', cat: 'jiaowu', name: '教学常规检查通知', title: tAbout('开展教学常规检查', false),
            salute: '全体教师：',
            fields: [
                { key: 'd1', label: '检查开始日期', type: 'date', def: todayYmd },
                { key: 'd2', label: '检查结束日期', type: 'date', def: function () { return addDaysYmd(2); } }
            ],
            body: function (v) {
                return [
                    '为进一步规范教学管理，提高教学质量，教务处定于' + v.d1.cn + '至' + v.d2.cn + '开展教学常规检查。',
                    '一、检查内容：教案编写、作业布置与批改、课堂教学、听课记录、教学进度执行情况。',
                    '二、检查方式：采取查阅资料、随堂听课、学生座谈等方式进行。',
                    '三、注意事项：',
                    '1. 请各任课教师提前整理教案、作业本、听课记录等材料，按学科分类摆放；',
                    '2. 请各教研组长配合做好检查组织工作，检查结果将纳入教师教学考核。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'jw_xueji', cat: 'jiaowu', name: '转学（学籍异动）通知', title: tAbout('办理转学（学籍异动）手续', false),
            salute: '各班主任、学生家长：',
            fields: [
                { key: 'd1', label: '办理开始日期', type: 'date', def: todayYmd },
                { key: 'd2', label: '办理截止日期', type: 'date', def: function () { return addDaysYmd(6); } }
            ],
            body: function (v) {
                return [
                    '根据学籍管理有关规定，现将转学（学籍异动）办理有关事项通知如下：',
                    '一、办理时间：' + v.d1.cn + '至' + v.d2.cn + '（工作日）。',
                    '二、办理地点：学校教务处。',
                    '三、所需材料：转学申请表、户口簿原件及复印件、原就读学校学籍证明、监护人身份证复印件。',
                    '四、注意事项：',
                    '1. 请需办理转学的学生家长在规定时间内到教务处提交材料，逾期不再受理；',
                    '2. 请相关班主任及时核实学生信息，配合做好学籍变更登记。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'jw_fudao', cat: 'jiaowu', name: '教辅资料征订通知', title: tAbout('做好教辅资料征订工作', true),
            salute: '各班主任、学生家长：',
            fields: [
                { key: 'd1', label: '征订截止日期', type: 'date', def: function () { return addDaysYmd(5); } },
                { key: 'fee', label: '征订金额', type: 'text', def: '按目录价格据实结算' }
            ],
            body: function (v) {
                return [
                    '根据教学需要，现就本学期教辅资料征订工作通知如下：',
                    '一、征订原则：坚持学生自愿、家长知情、学校服务的原则，严禁强制征订。',
                    '二、征订范围：各学科配套教辅资料，具体目录由教务处下发至各班主任。',
                    '三、征订费用：' + v.fee + '。',
                    '四、征订时间：请各班主任于' + v.d1.cn + '前将征订单汇总交教务处。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'jw_train', cat: 'jiaowu', name: '教师业务培训通知', title: tAbout('开展教师业务培训', false),
            salute: '全体教师：',
            fields: [fMeetingDate(), { key: 't1', label: '时间', type: 'time', def: '15:00' },
                { key: 'loc', label: '地点', type: 'text', def: '学校会议室' },
                { key: 'topic', label: '培训主题', type: 'text', def: '课堂教学技能提升' }],
            body: function (v) {
                return [
                    '为进一步提升教师业务能力，学校定于' + v.d1.cn + '' + v.t1 + '在' + v.loc + '开展教师业务培训。',
                    '一、培训主题：' + v.topic + '。',
                    '二、参训人员：全体任课教师。',
                    '三、注意事项：请参训教师按时到场，携带笔记本做好记录，培训期间将手机调至静音。',
                    '特此通知。'
                ];
            }
        },

        {
            id: 'jw_sub', cat: 'jiaowu', name: '代课安排通知', title: tAbout('做好代课安排工作', false),
            salute: '相关班级师生：',
            fields: [
                { key: 'teacher', label: '请假教师（原任课教师）', type: 'teacher', def: '' },
                { key: 'd1', label: '代课日期', type: 'date', def: todayYmd },
                { key: 'sub', label: '代课安排（按学科相近自动推荐，可逐节修改）', type: 'teachers', def: '' }
            ],
            body: function (v) {
                var who = v.teacher ? v.teacher + '老师' : '相关教师';
                var sp = v.subPeriods || 'all';
                var rows = formatSubsRows(v.sub, sp);
                var tableLines = [];
                if (rows.length) {
                    tableLines.push('| 班级 | 节次 | 学科 | 代课教师 |');
                    rows.forEach(function (cs) { tableLines.push('| ' + cs.join(' | ') + ' |'); });
                } else {
                    tableLines.push('（当前时段无代课安排）');
                }
                return [
                    who + '因病因事请假，现将代课安排通知如下：',
                    '一、代课时间：' + v.d1.cn + '。',
                    '二、代课安排：'
                ].concat(tableLines).concat([
                    '三、代课要求：',
                    '（一）代课教师为该班任教学科教师的，按本人所任学科正常授课。',
                    '（二）代课教师非该班任教学科教师的，负责该班学生考勤和课堂纪律管理，组织学生自习或按课表安排完成学习任务。',
                    '请相关班级学生服从代课教师管理，自觉遵守课堂纪律。',
                    '请假教师返校后，应及时了解班级学习情况，做好教学衔接。',
                    '特此通知。'
                ]);
            }
        },
        {
            id: 'jw_makeup', cat: 'jiaowu', name: '补课通知', title: tAbout('做好补课安排工作', false),
            salute: '全校师生：',
            fields: [
                { key: 'reason', label: '补课原因', type: 'text', def: '因节假日调休' },
                { key: 'd1', label: '补课日期', type: 'date', def: todayYmd },
                { key: 't1', label: '到校时间', type: 'time', def: '07:30' }
            ],
            body: function (v) {
                return [
                    v.reason + '，为完成本学期教学任务，经学校研究决定，全校统一安排补课。现将有关事项通知如下：',
                    '一、补课时间：' + v.d1.cn + '，学生于当日' + v.t1 + '前到校。',
                    '二、补课范围：全校各年级、各班学生，按调整后的课表正常上课。',
                    '三、补课地点：各班教室。',
                    '四、注意事项：',
                    '1. 请全体师生按时到校，不得迟到、缺席；',
                    '2. 请班主任提前通知学生及家长，做好往返途中安全教育；',
                    '3. 补课期间按正常上课要求执行，保持良好课堂纪律。',
                    '特此通知。'
                ];
            }
        },

        /* ========== 政教类 ========== */
        {
            id: 'zj_letter', cat: 'zhengjiao', name: '致家长一封信（假期安全）',
            title: function () { return '关于做好假期学生安全教育致家长的一封信'; },
            salute: '尊敬的家长朋友：',
            fields: [
                { key: 'd1', label: '放假开始日期', type: 'date', def: todayYmd },
                { key: 'd2', label: '放假结束日期', type: 'date', def: function () { return addDaysYmd(2); } }
            ],
            body: function (v) {
                return [
                    '假期将至，为确保学生度过一个安全、健康、充实的假期，现将有关事项告知如下：',
                    '一、加强监护。请家长切实履行监护责任，做到知去向、知同伴、知内容、知归时。',
                    '二、严防溺水。教育孩子不私自下水游泳，不擅自与他人结伴游泳，不到无安全设施、无救援人员的水域游泳，不盲目下水施救。',
                    '三、注意交通安全。教育孩子遵守交通规则，不乘坐无牌无证、超载车辆，未满12周岁不骑自行车上路。',
                    '四、注意居家安全。教育孩子安全用电用火，不玩火、不接触危险电器，谨防煤气中毒。',
                    '五、合理安排假期。督促孩子按时完成假期作业，坚持体育锻炼，积极参加有益的社会实践活动。',
                    '放假时间：' + v.d1.cn + '至' + v.d2.cn + '。请家长督促孩子按时返校上课。',
                    '特此告知。'
                ];
            }
        },
        {
            id: 'zj_drown', cat: 'zhengjiao', name: '防溺水安全教育通知', title: tAbout('开展防溺水安全教育工作', false),
            salute: '全体师生及家长：',
            fields: [],
            body: function () {
                return [
                    '当前天气炎热，溺水事故进入高发期。为切实保障学生生命安全，现就防溺水安全教育工作通知如下：',
                    '一、学生要做到“七不两会”：不私自下水游泳，不擅自与他人结伴游泳，不在无家长或教师带领的情况下游泳，不到无安全设施、无救援人员的水域游泳，不到不熟悉的水域游泳，不在上下学途中下溪河游泳，不熟悉水性不擅自下水施救；发现险情会相互提醒、劝阻并报告，会基本的自护、自救方法。',
                    '二、家长要做到“四知”：知去向、知同伴、知内容、知归时，切实履行监护责任。',
                    '三、各班主任要利用班会课开展防溺水专题教育，并做好家校沟通。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'zj_duty', cat: 'zhengjiao', name: '值周工作安排通知', title: tAbout('做好值周工作安排', false),
            salute: '各处室、各班级：',
            fields: [
                { key: 'd1', label: '值周开始日期', type: 'date', def: todayYmd },
                { key: 'd2', label: '值周结束日期', type: 'date', def: function () { return addDaysYmd(6); } },
                { key: 'leader', label: '值周老师', type: 'text', def: '' },
                { key: 'team', label: '值周学生会', type: 'text', def: '' }
            ],
            body: function (v) {
                return [
                    '现将本周值周工作安排通知如下：',
                    '一、值周时间：' + v.d1.cn + '至' + v.d2.cn + '。',
                    '二、值周老师：' + (v.leader || '（待定）') + '；值周学生会：' + (v.team || '（待定）') + '。',
                    '三、工作职责：',
                    '1. 负责早到校、课间、午休、放学时段校园秩序巡查；',
                    '2. 检查各班卫生、纪律、两操及课间活动情况；',
                    '3. 做好值周记录，周末汇总交政教处。',
                    '请值周师生认真履行职责，确保校园安全有序。特此通知。'
                ];
            }
        },

        /* ========== 后勤类 ========== */
        {
            id: 'hq_dorm', cat: 'houqin', name: '宿舍卫生检查通知', title: tAbout('开展学生宿舍卫生检查', false),
            salute: '各班主任、住宿学生：',
            fields: [fMeetingDate(), { key: 't1', label: '检查时间', type: 'time', def: '16:00' }],
            body: function (v) {
                return [
                    '为营造整洁、文明、安全的住宿环境，总务处定于' + v.d1.cn + '' + v.t1 + '开展学生宿舍卫生检查。',
                    '一、检查内容：宿舍地面、床铺、物品摆放、门窗玻璃、卫生间及用电安全。',
                    '二、检查标准：按《学生宿舍管理规定》执行，做到地面洁净、床铺整齐、物品有序、无违规电器。',
                    '三、注意事项：请住宿学生提前整理宿舍卫生，班主任做好督促检查；检查结果纳入班级量化考核。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'hq_food', cat: 'houqin', name: '食堂食品安全检查通知', title: tAbout('开展食堂食品安全检查', false),
            salute: '食堂管理人员、全体师生：',
            fields: [fMeetingDate()],
            body: function (v) {
                return [
                    '为保障师生饮食安全，总务处定于' + v.d1.cn + '开展食堂食品安全专项检查。',
                    '一、检查内容：食品采购索证索票、原料储存、加工操作、餐具消毒、从业人员健康证及留样制度落实情况。',
                    '二、检查方式：现场查看、查阅台账、随机询问。',
                    '三、注意事项：请食堂管理人员提前整理相关台账，配合检查；对发现的问题限期整改。',
                    '特此通知。'
                ];
            }
        },

        /* ========== 值班（其他） ========== */
        {
            id: 'bg_duty', cat: 'qita', name: '节假日值班安排通知', title: tAbout('做好节假日值班工作', false),
            salute: '全体教职工：',
            fields: [
                { key: 'd1', label: '值班开始日期', type: 'date', def: todayYmd },
                { key: 'd2', label: '值班结束日期', type: 'date', def: function () { return addDaysYmd(2); } },
                { key: 'loc', label: '值班地点', type: 'text', def: '学校办公室' }
            ],
            body: function (v) {
                return [
                    '为确保节假日期间校园安全，现将值班安排通知如下：',
                    '一、值班时间：' + v.d1.cn + '至' + v.d2.cn + '，每日8:00—17:00。',
                    '二、值班地点：' + v.loc + '。',
                    '三、值班职责：接听电话、巡查校园、接待来访，遇突发情况及时报告校领导并妥善处置。',
                    '四、注意事项：请值班人员按时到岗，不得擅自离岗、脱岗，做好值班交接和记录。',
                    '特此通知。'
                ];
            }
        },

        /* ========== 办公室类（对内教职工） ========== */
        {
            id: 'ban_shiji', cat: 'bangongshi', name: '作息时间调整通知', title: tAbout('调整作息时间及校门开闭时间', false),
            salute: '全体教职工：',
            fields: [
                { key: 'd1', label: '执行日期', type: 'date', def: todayYmd },
                { key: 't1', label: '上午上班时间', type: 'time', def: '07:30' },
                { key: 't2', label: '下午下班时间', type: 'time', def: '17:00' },
                { key: 't3', label: '校门开放时间', type: 'time', def: '07:00' }
            ],
            body: function (v) {
                return [
                    '为进一步规范学校日常管理，保障教育教学秩序，现将作息时间及校门开闭时间调整事项通知如下：',
                    '一、执行时间：自' + v.d1.cn + '起执行。',
                    '二、作息时间：上午' + v.t1 + '上班，下午' + v.t2 + '下班，午休期间保持校园安静。',
                    '三、校门管理：每日' + v.t3 + '开放校门，上课期间校门关闭；教职工凭工作证进出，外来人员须登记并经接待处室确认后方可入校。',
                    '四、请各处室、各班主任及时告知本部门教职工，严格按调整后的时间作息。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'ban_study', cat: 'bangongshi', name: '转发文件组织学习通知', title: tAbout('组织学习上级文件精神', false),
            salute: '全体教职工：',
            fields: [
                { key: 'forg', label: '发文单位', type: 'text', def: '上级教育主管部门' },
                { key: 'fname', label: '文件名称', type: 'text', def: '关于加强学校规范管理的通知' },
                { key: 'd1', label: '学习日期', type: 'date', def: todayYmd },
                { key: 't1', label: '学习时间', type: 'time', def: '15:00' },
                { key: 'loc', label: '学习地点', type: 'text', def: '学校会议室' }
            ],
            body: function (v) {
                return [
                    '现将' + v.forg + '《' + v.fname + '》转发给你们，并就组织学习有关事项通知如下：',
                    '一、学习时间：' + v.d1.cn + v.t1 + '。',
                    '二、学习地点：' + v.loc + '。',
                    '三、学习要求：',
                    '1. 各处室、各年级组组织本部门教职工集中学习，做到人人知晓、对照落实；',
                    '2. 学习结束后结合岗位实际开展讨论，形成学习记录于3日内报办公室；',
                    '3. 请全体教职工按时参加，不得缺席。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'ban_reception', cat: 'bangongshi', name: '公务接待及外来人员入校通知', title: tAbout('规范公务接待及外来人员入校管理', false),
            salute: '各处室、全体教职工：',
            fields: [
                { key: 'd1', label: '执行日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                return [
                    '为进一步规范公务接待和外来人员入校管理，维护校园安全秩序，现将有关事项通知如下：',
                    '一、自' + v.d1.cn + '起，外来人员入校须由接待处室提前向办公室报备，经同意后在校门登记，凭临时出入证进入校园。',
                    '二、公务接待坚持对口接待、从简节约的原则，接待处室须安排专人全程陪同，未经许可不得进入教学区、宿舍区。',
                    '三、来访人员离校时须到门卫处办理注销手续，接待处室于当日向办公室反馈接待情况。',
                    '四、未经批准，任何处室和个人不得以学校名义接待校外单位或人员。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'ban_vehicle', cat: 'bangongshi', name: '公务用车及外出报备通知', title: tAbout('规范公务用车及教职工外出报备', false),
            salute: '全体教职工：',
            fields: [
                { key: 'd1', label: '执行日期', type: 'date', def: todayYmd },
                { key: 'd2', label: '当月考勤汇总截止日期', type: 'date', def: function () { return addDaysYmd(2); } }
            ],
            body: function (v) {
                return [
                    '为规范公务用车管理，加强教职工外出报备和考勤工作，现将有关事项通知如下：',
                    '一、自' + v.d1.cn + '起，公务用车须提前1个工作日向办公室提交用车申请，说明事由、路线和乘车人数，经批准后统一派车。',
                    '二、教职工因公外出须填写外出报备单，经处室负责人签字后交办公室备案；因私离校按请假制度办理。',
                    '三、各处室于' + v.d2.cn + '前汇总本部门当月考勤情况，报办公室审核。',
                    '四、未经报备擅自外出的，按学校考勤管理规定处理。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'ban_affairs', cat: 'bangongshi', name: '公文报送及档案工作通知', title: tAbout('规范公文报送及档案管理', false),
            salute: '各处室：',
            fields: [
                { key: 'd1', label: '材料报送截止日期', type: 'date', def: function () { return addDaysYmd(5); } }
            ],
            body: function (v) {
                return [
                    '为进一步规范公文报送和档案管理工作，现将有关事项通知如下：',
                    '一、各处室形成的公文须按统一格式排版，经处室负责人审核后报办公室，由办公室统一登记、编号、印发。',
                    '二、需报送上级部门的材料，请于' + v.d1.cn + '前将电子稿和纸质稿交办公室，逾期不予受理。',
                    '三、各类文件、会议记录、活动资料按年度整理归档，于次年1月底前移交档案室。',
                    '四、跨处室的综合性活动由办公室统筹协调，相关处室须提前报送活动方案。',
                    '特此通知。'
                ];
            }
        },

        /* ========== 教务类（对内教师、班主任） ========== */
        {
            id: 'jw_timetable', cat: 'jiaowu', name: '课表发布通知', title: tAbout('发布本学期课表', false),
            salute: '各年级组、全体任课教师：',
            fields: [
                { key: 'd1', label: '执行日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                return [
                    '本学期课表已编排完成，现予发布，请各年级组、全体任课教师遵照执行。',
                    '一、执行时间：自' + v.d1.cn + '起按新课表上课。',
                    '二、课表查询：各班课表张贴于教室，电子版发至年级组工作群。',
                    '三、调课要求：因故需调课的，须提前1个工作日向教务处提交调课申请，经批准后方可调整；不得私自调课、占课。',
                    '四、请班主任将课表及时告知本班学生，任课教师提前熟悉上课班级和节次。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'jw_evening', cat: 'jiaowu', name: '早读晚自习时段安排通知', title: tAbout('规范早读及晚自习时段安排', false),
            salute: '各班主任、全体任课教师：',
            fields: [
                { key: 't1', label: '早读开始时间', type: 'time', def: '07:20' },
                { key: 't2', label: '晚自习开始时间', type: 'time', def: '19:00' },
                { key: 't3', label: '晚自习结束时间', type: 'time', def: '21:00' }
            ],
            body: function (v) {
                return [
                    '为规范早读和晚自习管理，保证有效学习时间，现将教学时段安排通知如下：',
                    '一、早读时间：每日' + v.t1 + '开始，由语文、英语教师轮流下班指导。',
                    '二、晚自习时间：' + v.t2 + '至' + v.t3 + '，由值班教师全程看班。',
                    '三、班主任须提前安排学生就座，维持自习纪律，不得安排与学习无关的活动。',
                    '四、值班教师须按时到岗，做好考勤记录，离岗前检查教室门窗、电源。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'jw_book', cat: 'jiaowu', name: '教材教辅及作业本发放通知', title: tAbout('发放教材教辅及作业本', false),
            salute: '各班主任、各年级组：',
            fields: [
                { key: 'd1', label: '发放日期', type: 'date', def: todayYmd },
                { key: 't1', label: '发放时间', type: 'time', def: '14:30' },
                { key: 'loc', label: '发放地点', type: 'text', def: '学校图书室' }
            ],
            body: function (v) {
                return [
                    '本学期教材、教辅及作业本已征订到位，现将发放安排通知如下：',
                    '一、发放时间：' + v.d1.cn + v.t1 + '。',
                    '二、发放地点：' + v.loc + '。',
                    '三、各班主任按班级人数清点领取，当面核对品种、数量，签字确认；如有缺漏当场登记补发。',
                    '四、教材教辅须按标准发放到学生，不得截留、挪用或挪作他用。',
                    '特此通知。'
                ];
            }
        },

        /* ========== 政教类（对内班主任、宿管） ========== */
        {
            id: 'zj_class', cat: 'zhengjiao', name: '班级评比及班主任考核通知', title: tAbout('开展班级评比及班主任常规考核', false),
            salute: '各班主任：',
            fields: [
                { key: 'd1', label: '检查评比日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                return [
                    '为进一步加强班级管理，现将班级评比及班主任常规考核有关事项通知如下：',
                    '一、评比时间：' + v.d1.cn + '组织检查评比。',
                    '二、评比内容：班级卫生、纪律、仪容仪表、学风建设及主题班会开展情况。',
                    '三、班主任常规考核按《班主任工作考核办法》执行，考核结果与班级评比一并计入学期绩效。',
                    '四、请各班主任对照标准提前自查整改，确保各项指标达标。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'zj_appearance', cat: 'zhengjiao', name: '仪容仪表及纪律整顿通知', title: tAbout('开展学生仪容仪表及纪律整顿', false),
            salute: '各班主任：',
            fields: [
                { key: 'd1', label: '检查开始日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                return [
                    '为严肃校纪校规，规范学生仪容仪表，现将有关要求通知如下：',
                    '一、自' + v.d1.cn + '起，开展学生仪容仪表和校内纪律专项整顿。',
                    '二、学生着装整洁得体，不染发、不佩戴首饰、不穿奇装异服；课间不在走廊追逐喧哗。',
                    '三、严禁校园欺凌、打架斗殴、携带管制刀具及危险物品，发现苗头及时报告政教处。',
                    '四、各班主任利用班会课组织学习，做好日常教育和排查，检查结果纳入班级评比。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'zj_theme', cat: 'zhengjiao', name: '德育主题教育活动通知', title: tAbout('开展德育主题教育及文体研学活动', false),
            salute: '各班主任：',
            fields: [
                { key: 'theme', label: '活动主题', type: 'text', def: '爱国主义教育' },
                { key: 'd1', label: '活动日期', type: 'date', def: todayYmd },
                { key: 't1', label: '活动时间', type: 'time', def: '15:00' },
                { key: 'loc', label: '活动地点', type: 'text', def: '学校操场' }
            ],
            body: function (v) {
                return [
                    '为落实立德树人根本任务，现将德育主题教育（文体研学）活动安排通知如下：',
                    '一、活动主题：' + v.theme + '。',
                    '二、活动时间：' + v.d1.cn + v.t1 + '；活动地点：' + v.loc + '。',
                    '三、各班主任组织本班学生全程参加，做好安全教育和纪律管理，活动期间不得擅自离队。',
                    '四、活动结束后，各班于3日内报送活动小结及影像资料。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'zj_check', cat: 'zhengjiao', name: '德育常规检查通报通知', title: tAbout('德育常规检查通报及评优材料报送', false),
            salute: '各班主任：',
            fields: [
                { key: 'd1', label: '整改材料报送截止日期', type: 'date', def: function () { return addDaysYmd(3); } }
            ],
            body: function (v) {
                return [
                    '现将本学期德育常规检查情况通报如下，并就整改和评优材料报送工作提出要求：',
                    '一、检查情况：各班班级卫生、纪律、仪容仪表总体良好，个别班级存在卫生死角、课间秩序松散等问题。',
                    '二、请各班主任对照问题逐项整改，于' + v.d1.cn + '前将整改情况书面报政教处。',
                    '三、评优材料按统一模板填写，事迹真实、数据准确，逾期未报视为放弃。',
                    '四、检查结果和评优情况纳入班级量化考核。',
                    '特此通知。'
                ];
            }
        },

        /* ========== 后勤类（对内后勤、班主任） ========== */
        {
            id: 'hq_repair', cat: 'houqin', name: '设施维修报修通知', title: tAbout('做好校舍及水电设施维修报修工作', false),
            salute: '各处室、各班主任、后勤人员：',
            fields: [
                { key: 'tel', label: '报修联系电话', type: 'text', def: '总务处办公室' },
                { key: 'd1', label: '受理起始日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                return [
                    '为及时做好校舍及水电门窗设施维修工作，现将报修安排通知如下：',
                    '一、报修范围：教室、宿舍、办公室门窗、水电线路、给排水及公共设施。',
                    '二、报修方式：发现损坏及时向总务处报修（联系电话：' + v.tel + '），并填写报修登记表，注明位置和损坏情况。',
                    '三、自' + v.d1.cn + '起，总务处按报修登记顺序安排维修，紧急情况当日处置。',
                    '四、请各班爱护公物，人为损坏的按学校规定承担维修费用。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'hq_property', cat: 'houqin', name: '校产物资管理通知', title: tAbout('规范校产物资采购领用及盘点', false),
            salute: '各处室、各班主任、后勤人员：',
            fields: [
                { key: 'd1', label: '公物盘点日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                return [
                    '为加强校产物资管理，现将采购、入库、领用及盘点工作安排通知如下：',
                    '一、各处室、各班主任按需填报物资需求，经审批后由总务处统一采购。',
                    '二、采购物资一律办理入库登记，领用时填写领用单，做到账物相符。',
                    '三、定于' + v.d1.cn + '开展公物盘点核查，各处室、各班提前清点本部门物资。',
                    '四、盘盈盘亏须说明原因，因管理不善造成损失的按学校规定处理。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'hq_env', cat: 'houqin', name: '绿化消杀保洁安排通知', title: tAbout('做好校园绿化消杀及保洁工作', false),
            salute: '各班主任、后勤及保洁人员：',
            fields: [
                { key: 'd1', label: '卫生大扫除日期', type: 'date', def: todayYmd },
                { key: 't1', label: '环境消杀时间', type: 'time', def: '17:30' }
            ],
            body: function (v) {
                return [
                    '为营造整洁优美的校园环境，现将绿化、消杀和保洁工作安排通知如下：',
                    '一、绿化维护：定期修剪花木、清除杂草，保持绿化带整洁。',
                    '二、环境消杀：' + v.t1 + '对教室、宿舍、食堂、厕所等重点区域进行消杀，各班提前清理桌面物品。',
                    '三、保洁作业：' + v.d1.cn + '开展全校卫生大扫除，各班负责本班教室和环境区。',
                    '四、请师生爱护校园环境，不乱扔垃圾，不践踏绿化。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'hq_safety', cat: 'houqin', name: '设施安全隐患排查通知', title: tAbout('开展校园设施安全隐患排查', false),
            salute: '各处室、各班主任、后勤人员：',
            fields: [
                { key: 'd1', label: '排查开始日期', type: 'date', def: todayYmd },
                { key: 'd2', label: '整改完成日期', type: 'date', def: function () { return addDaysYmd(7); } }
            ],
            body: function (v) {
                return [
                    '为消除校园安全隐患，保障师生安全，现将设施安全隐患排查工作通知如下：',
                    '一、排查时间：' + v.d1.cn + '起对校舍、围墙、水电、消防、体育设施进行全面排查。',
                    '二、各处室、各班主任配合排查本区域设施，发现隐患及时登记上报总务处。',
                    '三、一般隐患于' + v.d2.cn + '前完成整改，重大隐患报学校研究处理。',
                    '四、整改期间设置警示标志，严禁师生靠近危险区域。',
                    '特此通知。'
                ];
            }
        },

        /* ========== 财务类（对内教职工、班主任） ========== */
        {
            id: 'cw_reimburse', cat: 'caiwu', name: '报账及票据规范通知', title: tAbout('规范报账流程及票据管理', false),
            salute: '全体教职工：',
            fields: [
                { key: 'd1', label: '执行日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                return [
                    '为进一步规范财务报账管理，现将报账流程及票据要求通知如下：',
                    '一、自' + v.d1.cn + '起，报账一律凭合法有效的原始票据，发票内容须与支出事项一致。',
                    '二、报账流程：经办人填写报账单并粘贴票据，处室负责人审核签字，财务处复核，校长审批。',
                    '三、票据须字迹清晰、金额准确，不得涂改；白条、收据不得作为报账凭证。',
                    '四、报账原则上在支出发生后10个工作日内办理，跨月报账须说明原因。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'cw_ledger', cat: 'caiwu', name: '账务核对及收费台账通知', title: tAbout('做好账务核对及收费台账整理', false),
            salute: '财务处、食堂管理人员：',
            fields: [
                { key: 'd1', label: '核对完成日期', type: 'date', def: function () { return addDaysYmd(5); } }
            ],
            body: function (v) {
                return [
                    '为做好账务核对和收费台账整理工作，现将有关事项通知如下：',
                    '一、请于' + v.d1.cn + '前完成本月账务核对，做到账账相符、账实相符。',
                    '二、收费台账按项目分类登记，逐笔核对收费金额、人数和票据号，确保与银行流水、现金日记账一致。',
                    '三、核对中发现差异的，及时查明原因并书面说明，报财务处负责人审核。',
                    '四、台账资料按年度装订归档，妥善保管。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'cw_subsidy', cat: 'caiwu', name: '补助助学金发放核对通知', title: tAbout('做好补助及助学金发放核对工作', false),
            salute: '各班主任、财务处：',
            fields: [
                { key: 'd1', label: '信息核对截止日期', type: 'date', def: function () { return addDaysYmd(3); } }
            ],
            body: function (v) {
                return [
                    '为做好补助、助学金发放工作，现将发放前核对安排通知如下：',
                    '一、请各班主任于' + v.d1.cn + '前核对学生姓名、班级、银行账户等信息，确保准确无误。',
                    '二、核对名单在班级公示3日，无异议后签字确认报财务处。',
                    '三、发放工作由财务处统一办理，任何个人不得代领、截留、挪用。',
                    '四、发放完成后，班主任及时告知学生及家长查收。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'cw_refund', cat: 'caiwu', name: '校内退费办理通知', title: tAbout('办理校内退费手续', false),
            salute: '各班主任、全体教职工：',
            fields: [
                { key: 'd1', label: '办理截止日期', type: 'date', def: function () { return addDaysYmd(5); } }
            ],
            body: function (v) {
                return [
                    '为规范校内退费管理，现将退费手续办理有关事项通知如下：',
                    '一、办理时间：请于' + v.d1.cn + '前到财务处办理退费手续，逾期不予受理。',
                    '二、办理流程：申请人填写退费申请单，经班主任（或处室负责人）核实签字后，报财务处审核办理。',
                    '三、办理退费须交回原缴费票据，票据遗失的须书面说明并由两名以上知情人签字证明。',
                    '四、退费一律通过原缴费渠道退回，不得以现金方式支付给他人。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'kx_boarding', cat: 'kaixue', name: '住校生入住安排通知', title: tAbout('做好住校生入住安排', false),
            salute: '各位家长、全体住校生：',
            fields: [
                { key: 'd1', label: '入住日期', type: 'date', def: todayYmd },
                { key: 't1', label: '入住时间', type: 'time', def: '14:00' },
                { key: 'loc', label: '入住地点', type: 'text', def: '学生宿舍楼' }
            ],
            body: function (v) {
                return [
                    '为做好住校生入住工作，保障学生住宿安全和生活秩序，现将有关事项通知如下：',
                    '一、入住时间：' + v.d1.cn + v.t1 + '起办理入住手续。',
                    '二、入住地点：' + v.loc + '，按分配床位对号入住，不得私自调换。',
                    '三、携带物品：被褥、洗漱用品、换洗衣物等生活用品；严禁携带管制刀具、大功率电器及易燃易爆物品。',
                    '四、住校生须遵守宿舍管理制度，按时就寝、起床，保持宿舍整洁，不得留宿他人。',
                    '请各位家长配合做好学生入住准备，共同维护宿舍秩序。'
                ];
            }
        },
        {
            id: 'fj_typhoon', cat: 'fangjia', name: '恶劣天气停课通知', title: tAbout('恶劣天气停课安排', false),
            salute: '各位家长、全体师生：',
            fields: [
                { key: 'd1', label: '停课日期', type: 'date', def: todayYmd },
                { key: 'd2', label: '复课日期', type: 'date', def: function () { return addDaysYmd(1); } },
                { key: 'reason', label: '停课原因', type: 'text', def: '强降雨天气' }
            ],
            body: function (v) {
                return [
                    '接上级部门通知，因' + v.reason + '，为确保师生生命安全，经学校研究决定停课。现将有关事项通知如下：',
                    '一、停课时间：' + v.d1.cn + '停课一天，' + v.d2.cn + '恢复正常上课。',
                    '二、停课期间学生一律不到校，居家学习，请家长切实履行监护责任。',
                    '三、请家长教育学生不外出、不涉水、不在危险区域逗留，注意用电用火安全。',
                    '四、复课前如天气仍有变化，学校将通过班级群另行通知。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'fj_adjust', cat: 'fangjia', name: '调休安排通知', title: tAbout('节假日调休安排', false),
            salute: '全体教职工：',
            fields: [
                { key: 'd1', label: '调休开始日期', type: 'date', def: todayYmd },
                { key: 'd2', label: '调休结束日期', type: 'date', def: function () { return addDaysYmd(2); } },
                { key: 'd3', label: '补班（上课）日期', type: 'date', def: function () { return addDaysYmd(6); } }
            ],
            body: function (v) {
                return [
                    '根据上级节假日安排，结合学校教学实际，现将调休安排通知如下：',
                    '一、调休时间：' + v.d1.cn + '至' + v.d2.cn + '调休，共' + dayCount(v.d1.ymd, v.d2.ymd) + '天。',
                    '二、补班安排：' + v.d3.cn + '正常上班上课，按当日课表执行。',
                    '三、调休期间各处室安排好值班人员，做好校园安全巡查和应急处置。',
                    '四、调休前后不得擅自调整课程，确需调整的报教务处审批。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'hy_quality', cat: 'huiyi', name: '教学质量分析会通知', title: tAbout('召开教学质量分析会', false),
            salute: '各年级组长、各学科教师：',
            fields: [fMeetingDate(), { key: 't1', label: '时间', type: 'time', def: '15:30' }, fMeetingLoc()],
            body: function (v) {
                return [
                    '为全面分析教学质量，查找教学薄弱环节，经研究，定于' + v.d1.cn + v.t1 + '在' + v.loc + '召开教学质量分析会。',
                    '一、参会人员：各年级组长、各学科教研组长及任课教师。',
                    '二、会议内容：通报本次考试质量数据，分析学科教学和学生学情，研究改进措施。',
                    '三、参会要求：请各年级组长提前准备本年级质量分析材料并于会前交教务处；参会人员准时到会，做好记录。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'hy_safety', cat: 'huiyi', name: '安全工作会议通知', title: tAbout('召开学校安全工作会议', false),
            salute: '各处室负责人、各班主任：',
            fields: [fMeetingDate(), { key: 't1', label: '时间', type: 'time', def: '16:00' }, fMeetingLoc()],
            body: function (v) {
                return [
                    '为切实做好校园安全工作，落实安全责任，经研究，定于' + v.d1.cn + v.t1 + '在' + v.loc + '召开学校安全工作会议。',
                    '一、参会人员：各处室负责人、各班主任、门卫及宿管人员。',
                    '二、会议内容：传达上级安全工作要求，分析当前校园安全形势，部署隐患排查、食品卫生、消防及防溺水等工作。',
                    '三、参会要求：请参会人员按时到会，结合本部门实际准备发言，会后抓好落实。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'hy_parent', cat: 'huiyi', name: '家长委员会会议通知', title: tAbout('召开家长委员会会议', false),
            salute: '各位家长委员会委员：',
            fields: [fMeetingDate(), { key: 't1', label: '时间', type: 'time', def: '15:00' }, fMeetingLoc()],
            body: function (v) {
                return [
                    '为进一步加强家校沟通，发挥家长委员会的监督和参谋作用，经研究，定于' + v.d1.cn + v.t1 + '在' + v.loc + '召开家长委员会会议。',
                    '一、参会人员：学校家长委员会全体委员。',
                    '二、会议内容：通报学校教育教学工作情况，听取委员意见建议，研究学生管理和家校共育有关事项。',
                    '三、请各位委员提前安排好工作，准时参会；因故不能参加的，请提前向政教处请假。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'ks_review', cat: 'kaoshi', name: '考前复习安排通知', title: tAbout('做好考前复习工作', false),
            salute: '各年级组、全体任课教师：',
            fields: [
                { key: 'exam', label: '考试名称', type: 'text', def: '期中质量检测' },
                { key: 'd1', label: '复习开始日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                return [
                    '为帮助学生系统梳理知识、提高复习效率，现将' + v.exam + '考前复习安排通知如下：',
                    '一、复习时间：自' + v.d1.cn + '起进入复习阶段，至考试前一日结束。',
                    '二、各任课教师依据课程标准和考试范围制定复习计划，突出重点、突破难点，不得随意缩减教学内容。',
                    '三、复习期间从严控制作业总量，保证学生休息时间，不得挤占体育、艺术等课程。',
                    '四、各班主任做好学生思想动员和考前心理疏导，指导学生合理安排作息。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'ks_paper', cat: 'kaoshi', name: '试卷印制及保密通知', title: tAbout('做好试卷印制及保密工作', false),
            salute: '教务处、各学科命题教师：',
            fields: [
                { key: 'd1', label: '交卷截止日期', type: 'date', def: function () { return addDaysYmd(3); } },
                { key: 'loc', label: '试卷保管地点', type: 'text', def: '教务处保密柜' }
            ],
            body: function (v) {
                return [
                    '为做好本次考试试卷印制和保密工作，现将有关事项通知如下：',
                    '一、命题教师须于' + v.d1.cn + '前将试卷电子稿和参考答案交教务处，试题须经教研组长审核签字。',
                    '二、试卷由教务处统一印制、装袋、封存，存放于' + v.loc + '，实行专人保管、双人双锁。',
                    '三、参与命题、印制、保管的人员须严格保密，不得以任何方式泄露试题内容。',
                    '四、考试结束前任何人不得拆封试卷袋；违反保密规定的，按学校有关规定严肃处理。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'ks_graduate', cat: 'kaoshi', name: '毕业考试通知', title: tAbout('组织毕业班毕业考试', false),
            salute: '各毕业班班主任、任课教师：',
            fields: [
                { key: 'd1', label: '考试开始日期', type: 'date', def: todayYmd },
                { key: 'd2', label: '考试结束日期', type: 'date', def: function () { return addDaysYmd(2); } }
            ],
            body: function (v) {
                return [
                    '根据学校教学计划，现将毕业班毕业考试有关事项通知如下：',
                    '一、考试时间：' + v.d1.cn + '至' + v.d2.cn + '，具体科目及时间安排另行下发。',
                    '二、考试科目：语文、数学、缅文、英文、佤文及思想品德等规定科目。',
                    '三、各班主任提前做好考风考纪教育，学生须持学生证按规定考场、座号参加考试。',
                    '四、任课教师配合教务处做好命题、监考和阅卷工作，成绩于考试结束后3日内汇总上报。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'sf_insurance', cat: 'shoufei', name: '学生平安保险费代收通知', title: tAbout('代收学生平安保险费', false),
            salute: '各位家长：',
            fields: [
                { key: 'fee', label: '保险费标准（元/生/学年）', type: 'text', def: '60' },
                { key: 'd1', label: '缴费截止日期', type: 'date', def: function () { return addDaysYmd(7); } }
            ],
            body: function (v) {
                return [
                    '为增强学生抵御意外风险能力，根据上级有关要求，学校协助保险公司代收学生平安保险费。现将有关事项通知如下：',
                    '一、投保标准：' + v.fee + '元/生/学年，保险期限一学年。',
                    '二、缴费时间：请于' + v.d1.cn + '前到学校财务处办理。',
                    '三、投保坚持自愿原则，家长可根据实际情况决定是否投保，学校不强制、不搭车收费。',
                    '四、缴费后请妥善保管缴费凭证，保险条款及理赔流程可向班主任或财务处咨询。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'sf_other', cat: 'shoufei', name: '代收费项目公示通知', title: tAbout('公示本学期代收费项目', false),
            salute: '各位家长：',
            fields: [
                { key: 'items', label: '代收费项目及标准（每行一项）', type: 'textarea', def: '作业本费：15元/生/学期\n教辅资料费：按实结算，多退少补' },
                { key: 'd1', label: '缴费截止日期', type: 'date', def: function () { return addDaysYmd(7); } }
            ],
            body: function (v) {
                var lines = ['为规范学校收费行为，现将本学期代收费项目及标准公示如下：', '一、代收费项目及标准：'];
                String(v.items || '').split('\n').forEach(function (s, i) {
                    if (s.trim()) lines.push((i + 1) + '. ' + s.trim() + '；');
                });
                lines.push('二、缴费时间：请于' + v.d1.cn + '前到学校财务处办理。');
                lines.push('三、代收费坚持自愿、据实收取、及时结算的原则，学期结束后统一结算，多退少补。');
                lines.push('四、学校不收取任何未经公示的费用，欢迎家长监督。');
                lines.push('特此通知。');
                return lines;
            }
        },
        {
            id: 'hd_art', cat: 'huodong', name: '校园文化艺术节通知', title: tAbout('举办校园文化艺术节', false),
            salute: '各班主任、全体师生：',
            fields: [
                { key: 'd1', label: '开幕日期', type: 'date', def: todayYmd },
                { key: 'd2', label: '闭幕日期', type: 'date', def: function () { return addDaysYmd(2); } },
                { key: 'loc', label: '活动地点', type: 'text', def: '学校操场' }
            ],
            body: function (v) {
                return [
                    '为丰富校园文化生活，展示学生艺术素养，学校决定举办校园文化艺术节。现将有关事项通知如下：',
                    '一、活动时间：' + v.d1.cn + '至' + v.d2.cn + '。',
                    '二、活动地点：' + v.loc + '。',
                    '三、活动内容：文艺汇演、书画作品展、手工制作展示及班级合唱比赛。',
                    '四、各班主任组织学生积极报名，于活动前3日将节目名单和参展作品报政教处。',
                    '五、活动期间各班加强安全教育和管理，确保活动安全有序。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'hd_reading', cat: 'huodong', name: '读书活动通知', title: tAbout('开展校园读书活动', false),
            salute: '各班主任、全体师生：',
            fields: [
                { key: 'theme', label: '活动主题', type: 'text', def: '书香校园·快乐阅读' },
                { key: 'd1', label: '活动开始日期', type: 'date', def: todayYmd },
                { key: 'd2', label: '活动结束日期', type: 'date', def: function () { return addDaysYmd(30); } }
            ],
            body: function (v) {
                return [
                    '为培养学生良好的阅读习惯，营造浓厚的读书氛围，学校决定开展读书活动。现将有关事项通知如下：',
                    '一、活动主题：' + v.theme + '。',
                    '二、活动时间：' + v.d1.cn + '至' + v.d2.cn + '。',
                    '三、活动内容：班级读书角建设、每日晨读、读书笔记评比和读书分享会。',
                    '四、各班主任指导学生制定阅读计划，每月推荐一本好书，做好读书笔记。',
                    '五、活动结束后评选“阅读之星”和“书香班级”，并予以表彰。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'hd_labor', cat: 'huodong', name: '劳动教育实践活动通知', title: tAbout('开展劳动教育实践活动', false),
            salute: '各班主任、全体师生：',
            fields: [
                { key: 'd1', label: '活动日期', type: 'date', def: todayYmd },
                { key: 't1', label: '活动时间', type: 'time', def: '15:00' },
                { key: 'loc', label: '活动地点', type: 'text', def: '学校劳动实践基地' }
            ],
            body: function (v) {
                return [
                    '为落实劳动教育要求，培养学生劳动习惯和实践能力，现将劳动教育实践活动安排通知如下：',
                    '一、活动时间：' + v.d1.cn + v.t1 + '。',
                    '二、活动地点：' + v.loc + '。',
                    '三、活动内容：校园绿化管护、环境区清扫、农作物种植与管护等。',
                    '四、各班自备劳动工具，班主任全程带队，做好安全教育和分工安排。',
                    '五、活动结束后各班清点工具、清理场地，做好活动记录。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'hd_graduate', cat: 'huodong', name: '毕业典礼通知', title: tAbout('举行毕业典礼', false),
            salute: '各毕业班班主任、全体毕业生及家长：',
            fields: [fMeetingDate(), { key: 't1', label: '时间', type: 'time', def: '09:00' }, { key: 'loc', label: '地点', type: 'text', def: '学校操场' }],
            body: function (v) {
                return [
                    '学校定于' + v.d1.cn + v.t1 + '在' + v.loc + '举行毕业典礼。',
                    '一、参加人员：全体毕业生、毕业班班主任及任课教师，欢迎家长参加。',
                    '二、毕业生统一着校服，按班级列队入场，提前15分钟到位。',
                    '三、各班班主任负责本班学生组织、纪律和安全，典礼期间不得随意走动。',
                    '四、如遇恶劣天气，典礼地点改在学校礼堂，另行通知。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'ban_seal', cat: 'bangongshi', name: '印章使用管理通知', title: tAbout('规范学校印章使用管理', false),
            salute: '各处室、全体教职工：',
            fields: [
                { key: 'd1', label: '执行日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                return [
                    '为规范学校印章管理，防范用印风险，现将有关事项通知如下：',
                    '一、自' + v.d1.cn + '起，学校公章、财务专用章由办公室统一保管，实行专人负责、用印登记。',
                    '二、使用印章须填写用印审批单，经处室负责人审核、校长批准后方可用印。',
                    '三、严禁在空白纸张、空白证明上盖章，严禁私自携带印章外出。',
                    '四、用印材料须留存复印件备查，登记内容包括用印事由、份数、经办人和日期。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'ban_meetingroom', cat: 'bangongshi', name: '会议室使用管理通知', title: tAbout('规范会议室使用管理', false),
            salute: '各处室、全体教职工：',
            fields: [
                { key: 'd1', label: '执行日期', type: 'date', def: todayYmd },
                { key: 'loc', label: '会议室名称', type: 'text', def: '学校会议室' }
            ],
            body: function (v) {
                return [
                    '为规范' + v.loc + '使用管理，提高使用效率，现将有关事项通知如下：',
                    '一、自' + v.d1.cn + '起，使用会议室须提前1个工作日向办公室预约登记，说明使用时间、事由和人数。',
                    '二、使用部门负责会场布置和会后清理，保持桌椅整齐、地面整洁，关闭电源门窗。',
                    '三、爱护室内设备和公物，人为损坏的照价赔偿。',
                    '四、会议室内禁止吸烟、喧哗，不得从事与会议无关的活动。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'jw_homework', cat: 'jiaowu', name: '作业管理规范通知', title: tAbout('规范学生作业管理', false),
            salute: '各年级组、全体任课教师：',
            fields: [
                { key: 'd1', label: '执行日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                return [
                    '为落实作业管理要求，减轻学生过重课业负担，现将有关事项通知如下：',
                    '一、自' + v.d1.cn + '起，各学科作业实行总量控制，一、二年级不布置书面家庭作业，三至六年级书面作业平均完成时间不超过60分钟。',
                    '二、作业布置须精选、分层，不得布置机械重复和惩罚性作业，不得以增加作业量代替教学。',
                    '三、作业须全批全改、及时反馈，不得要求家长批改作业或代为检查。',
                    '四、各年级组每月检查一次作业布置和批改情况，结果纳入教学常规考核。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'jw_elective', cat: 'jiaowu', name: '校本课程开设通知', title: tAbout('开设校本课程及兴趣小组', false),
            salute: '各年级组、各班主任：',
            fields: [
                { key: 'd1', label: '开课日期', type: 'date', def: todayYmd },
                { key: 't1', label: '上课时间', type: 'time', def: '15:30' }
            ],
            body: function (v) {
                return [
                    '为丰富课程内容，发展学生特长，学校决定开设校本课程及兴趣小组。现将有关事项通知如下：',
                    '一、开课时间：自' + v.d1.cn + '起，每周固定时间' + v.t1 + '开展活动。',
                    '二、课程设置：开设阅读、书法、音乐、美术、体育、手工等兴趣小组，学生按志愿报名参加。',
                    '三、各班主任组织学生报名，汇总名单后报教务处统一编排。',
                    '四、任课教师须制定活动计划，做好考勤和安全管理，学期末提交活动总结。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'jw_plan', cat: 'jiaowu', name: '教学计划报送通知', title: tAbout('报送本学期教学计划', false),
            salute: '各年级组、全体任课教师：',
            fields: [
                { key: 'd1', label: '报送截止日期', type: 'date', def: function () { return addDaysYmd(5); } }
            ],
            body: function (v) {
                return [
                    '为规范教学管理，保证教学工作有序开展，现将本学期教学计划报送有关事项通知如下：',
                    '一、各任课教师按课程标准编写本学期教学计划，内容包括教学目标、进度安排、重难点和评价方式。',
                    '二、教学计划须经教研组长审核签字，于' + v.d1.cn + '前交教务处。',
                    '三、教学进度须与计划一致，因故调整的报教务处备案。',
                    '四、教务处将结合教学常规检查，对计划执行情况进行抽查。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'zj_mobile', cat: 'zhengjiao', name: '学生手机管理通知', title: tAbout('加强学生手机管理', false),
            salute: '各位家长、各班主任：',
            fields: [
                { key: 'd1', label: '执行日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                return [
                    '为保护学生视力，防止沉迷网络和游戏，现将学生手机管理有关事项通知如下：',
                    '一、自' + v.d1.cn + '起，学生原则上不得将手机带入校园；确有需要的，须由家长提出书面申请，经班主任同意后交学校统一保管，放学时领回。',
                    '二、住校生手机于每周日晚交宿管统一保管，周五放学前领回。',
                    '三、严禁学生在上课、自习、就寝期间使用手机，严禁利用手机拍摄传播不良信息。',
                    '四、请家长配合学校做好教育引导，共同监督学生合理使用电子产品。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'zj_sleep', cat: 'zhengjiao', name: '学生睡眠管理通知', title: tAbout('加强学生睡眠管理', false),
            salute: '各位家长、各班主任：',
            fields: [
                { key: 't1', label: '住校生就寝时间', type: 'time', def: '21:30' },
                { key: 't2', label: '住校生起床时间', type: 'time', def: '06:30' }
            ],
            body: function (v) {
                return [
                    '为保证学生充足睡眠，促进身心健康发展，现将睡眠管理有关事项通知如下：',
                    '一、住校生统一于' + v.t1 + '就寝、' + v.t2 + '起床，宿管人员按时查寝，保持宿舍安静。',
                    '二、走读生家长督促孩子按时作息，小学生每天睡眠时间应达到10小时。',
                    '三、各班主任控制作业总量，不得因作业挤占学生睡眠时间。',
                    '四、就寝后禁止使用手机、聊天、看书，保证睡眠质量。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'zj_psych', cat: 'zhengjiao', name: '心理健康教育通知', title: tAbout('开展学生心理健康教育', false),
            salute: '各班主任、全体教师：',
            fields: [
                { key: 'd1', label: '活动开始日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                return [
                    '为加强学生心理健康教育，促进学生身心健康发展，现将有关事项通知如下：',
                    '一、自' + v.d1.cn + '起，各班每月开展一次心理健康主题班会，普及情绪管理和人际交往知识。',
                    '二、各班主任关注学生情绪变化和行为异常，建立重点关注学生台账，及时沟通疏导。',
                    '三、学校心理辅导室每周定时开放，为学生提供个别咨询，严格保护学生隐私。',
                    '四、发现学生有严重心理问题的，及时告知家长并联系专业机构介入。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'zj_traffic', cat: 'zhengjiao', name: '交通安全教育通知', title: tAbout('开展交通安全教育', false),
            salute: '各位家长、各班主任：',
            fields: [
                { key: 'd1', label: '活动日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                return [
                    '为增强学生交通安全意识，预防交通事故发生，现将交通安全教育有关事项通知如下：',
                    '一、' + v.d1.cn + '各班利用班会课开展交通安全专题教育，学习交通规则和避险常识。',
                    '二、学生上下学不得乘坐无牌无证、超载车辆，不乘坐农用车、三轮车。',
                    '三、未满12周岁不得骑自行车上路，未满16周岁不得骑电动自行车。',
                    '四、请家长按时接送学生，接送车辆在校门外指定区域有序停放，不得堵塞校门。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'zj_honor', cat: 'zhengjiao', name: '三好学生评选通知', title: tAbout('开展三好学生及优秀学生干部评选', false),
            salute: '各班主任：',
            fields: [
                { key: 'd1', label: '评选材料报送截止日期', type: 'date', def: function () { return addDaysYmd(7); } }
            ],
            body: function (v) {
                return [
                    '为表彰先进、树立典型，现将三好学生及优秀学生干部评选工作有关事项通知如下：',
                    '一、评选标准：思想品德好、学习好、身体好，遵守校纪校规，无违纪记录；优秀学生干部另须工作认真负责。',
                    '二、评选程序：学生自评、班级民主评议、班主任推荐，报政教处审核后公示。',
                    '三、各班推荐名额按班级人数的10%掌握，于' + v.d1.cn + '前将推荐表报政教处。',
                    '四、评选坚持公开、公平、公正，严禁弄虚作假，公示期间有异议的可向政教处反映。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'hq_outage', cat: 'houqin', name: '停水停电通知', title: tAbout('停水停电安排', false),
            salute: '各处室、各班级：',
            fields: [
                { key: 'd1', label: '停水停电日期', type: 'date', def: todayYmd },
                { key: 't1', label: '开始时间', type: 'time', def: '08:00' },
                { key: 't2', label: '恢复时间', type: 'time', def: '17:00' },
                { key: 'reason', label: '停水停电原因', type: 'text', def: '线路检修' }
            ],
            body: function (v) {
                return [
                    '因' + v.reason + '，学校将临时停水停电，现将有关事项通知如下：',
                    '一、停水停电时间：' + v.d1.cn + v.t1 + '至' + v.t2 + '。',
                    '二、请各处室、各班级提前做好准备，关闭电器电源，避免设备损坏。',
                    '三、停水期间食堂、宿舍用水由总务处统一安排，请师生节约用水。',
                    '四、恢复供水供电后，请检查水电设施是否正常，发现问题及时报总务处。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'hq_gate', cat: 'houqin', name: '校门安全管理通知', title: tAbout('加强校门安全管理', false),
            salute: '全体师生、家长及来访人员：',
            fields: [
                { key: 'd1', label: '执行日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                return [
                    '为加强校园安全管理，保障师生人身安全，现将校门管理有关事项通知如下：',
                    '一、自' + v.d1.cn + '起，校门实行封闭管理，上课期间校门关闭，学生不得擅自离校。',
                    '二、学生因病因事离校须持班主任签发的假条，经门卫登记后方可离校。',
                    '三、外来人员及车辆须登记并接受检查，经被访处室确认后入校，未经许可不得进入校园。',
                    '四、严禁无关人员、商贩在校门口滞留、摆摊设点。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'cw_budget', cat: 'caiwu', name: '经费预算编报通知', title: tAbout('编报年度经费预算', false),
            salute: '各处室：',
            fields: [
                { key: 'd1', label: '预算报送截止日期', type: 'date', def: function () { return addDaysYmd(10); } }
            ],
            body: function (v) {
                return [
                    '为做好年度经费预算编制工作，现将有关事项通知如下：',
                    '一、各处室结合工作实际测算年度经费需求，按项目填报预算表，注明用途、金额和测算依据。',
                    '二、预算表经处室负责人审核签字后，于' + v.d1.cn + '前报财务处汇总。',
                    '三、坚持量入为出、保证重点、勤俭节约的原则，不得虚列项目、虚增支出。',
                    '四、预算经学校审批后执行，执行中不得随意调整，确需调整的按规定程序办理。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'cw_asset', cat: 'caiwu', name: '固定资产清查通知', title: tAbout('开展固定资产清查', false),
            salute: '各处室、各班级：',
            fields: [
                { key: 'd1', label: '清查开始日期', type: 'date', def: todayYmd },
                { key: 'd2', label: '清查完成日期', type: 'date', def: function () { return addDaysYmd(7); } }
            ],
            body: function (v) {
                return [
                    '为加强固定资产管理，摸清资产底数，现将固定资产清查工作通知如下：',
                    '一、清查时间：' + v.d1.cn + '至' + v.d2.cn + '。',
                    '二、清查范围：房屋、设备、办公家具、教学仪器、图书等固定资产。',
                    '三、各处室、各班按资产清单逐项核对，做到账、卡、物相符，标签完整。',
                    '四、盘盈盘亏及损坏报废的，须说明原因并填报处置申请表，报财务处审核。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'tb_teacher_critic', cat: 'tongbao', name: '批评通报（教职工）', title: tAbout('对违反工作纪律情况的通报', false),
            salute: '各处室、全体教职工：',
            fields: [
                { key: 'name', label: '姓名', type: 'text', def: '' },
                { key: 'dept2', label: '所属处室', type: 'text', def: '' },
                { key: 'matter', label: '主要问题', type: 'text', def: '无故缺课3节' },
                { key: 'action', label: '处理决定', type: 'text', def: '警告' },
                { key: 'd1', label: '通报日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                return [
                    '近期，学校在日常管理中查处了部分教职工违反工作纪律的问题。为严肃纪律、警示教育全体教职工，现将有关情况通报如下：',
                    '一、基本情况：' + v.dept2 + '教师' + v.name + '，' + v.matter + '。',
                    '二、处理决定：经学校研究，决定对' + v.name + '老师予以' + v.action + '，并在全校范围内通报批评。',
                    '三、工作要求：',
                    '1. 全体教职工要引以为戒，严格遵守学校各项规章制度，认真履行岗位职责；',
                    '2. 各处室负责人要加强本部门人员的日常管理和教育提醒，发现问题及时纠正；',
                    '3. 对再次出现类似问题的，从严处理。',
                    '特此通报。'
                ];
            }
        },
        {
            id: 'tb_student_critic', cat: 'tongbao', name: '批评通报（学生）', title: tAbout('对学生违纪情况的通报', false),
            salute: '各班主任、全体同学：',
            fields: [
                { key: 'name', label: '姓名', type: 'text', def: '' },
                { key: 'cls', label: '所在班级', type: 'text', def: '' },
                { key: 'matter', label: '主要问题', type: 'text', def: '上课期间擅自离校' },
                { key: 'action', label: '处理决定', type: 'text', def: '警告' },
                { key: 'd1', label: '通报日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                return [
                    '近期，学校对部分学生违反校纪校规的问题进行了调查处理。为严肃校纪、教育本人、警示全体学生，现将有关情况通报如下：',
                    '一、基本情况：' + v.cls + '学生' + v.name + '，' + v.matter + '。',
                    '二、处理决定：经学校研究，决定给予' + v.name + '同学' + v.action + '，并在全校范围内通报批评。',
                    '三、工作要求：',
                    '1. 全体同学要引以为戒，自觉遵守《中小学生守则》和学校各项规章制度；',
                    '2. 各班主任要加强班级日常管理，及时掌握学生思想动态，做好教育引导；',
                    '3. 希望受通报的同学认识错误、认真改正，争取进步。',
                    '特此通报。'
                ];
            }
        },
        {
            id: 'cf_expel', cat: 'tongbao', name: '开除学籍处分决定', title: function (v) { return '关于给予' + (v.name || '×××') + '同学开除学籍处分的决定'; },
            salute: '各处室、各年级、全体师生：',
            fields: [
                { key: 'name', label: '学生姓名', type: 'text', def: '' },
                { key: 'cls', label: '所在班级', type: 'text', def: '' },
                { key: 'matter', label: '主要违纪事实', type: 'textarea', def: '在校期间多次违反校纪校规，经教育仍不改正' },
                { key: 'basis', label: '处分依据', type: 'text', def: '《中小学生守则》及《学校学生违纪处分规定》有关条款' },
                { key: 'd1', label: '决定日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                return [
                    v.cls + '学生' + (v.name || '×××') + '，' + v.matter + '。其行为已严重违反校纪校规，在师生中造成恶劣影响。',
                    '为严肃校纪、教育本人、警示他人，根据' + v.basis + '，经学校行政会议研究，决定给予' + (v.name || '×××') + '同学开除学籍处分，自' + v.d1.cn + '起生效。',
                    '如对本决定不服，可在接到本决定之日起5个工作日内向学校学生申诉处理委员会提出书面申诉；逾期未提出申诉的，视为放弃申诉权利。',
                    '希望全体同学引以为戒，自觉遵守《中小学生守则》和学校各项规章制度，做遵纪守法、文明向上的好学生。'
                ];
            }
        },
        {
            id: 'tb_teacher_honor', cat: 'tongbao', name: '表扬通报（教职工）', title: tAbout('对工作表现突出教职工的表扬通报', false),
            salute: '各处室、全体教职工：',
            fields: [
                { key: 'name', label: '姓名', type: 'text', def: '' },
                { key: 'dept2', label: '所属处室', type: 'text', def: '' },
                { key: 'matter', label: '主要事迹', type: 'text', def: '认真负责、教学成绩突出' },
                { key: 'd1', label: '通报日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                return [
                    '本学期以来，全体教职工立足岗位、扎实工作，涌现出一批表现突出的先进个人。为表彰先进、鼓舞干劲，现将有关情况通报如下：',
                    '一、表扬对象：' + v.dept2 + '教师' + v.name + '。',
                    '二、主要事迹：' + v.matter + '。',
                    '三、希望受表扬的同志珍惜荣誉、继续努力；全体教职工要以先进为榜样，爱岗敬业、扎实工作，共同推动学校各项工作再上新台阶。',
                    '特此通报。'
                ];
            }
        },
        {
            id: 'tb_student_honor', cat: 'tongbao', name: '表扬通报（学生）', title: tAbout('对表现优秀学生及班级的表扬通报', false),
            salute: '各班主任、全体同学：',
            fields: [
                { key: 'name', label: '表扬对象', type: 'text', def: '' },
                { key: 'matter', label: '主要事迹', type: 'text', def: '学习勤奋、乐于助人、班级工作突出' },
                { key: 'd1', label: '通报日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                return [
                    '在本学期学习生活中，我校学生积极向上、勤奋好学，涌现出一批表现突出的个人和集体。为表彰先进、树立典型，现将有关情况通报如下：',
                    '一、表扬对象：' + v.name + '。',
                    '二、主要事迹：' + v.matter + '。',
                    '三、希望受表扬的同学和班级珍惜荣誉、再接再厉；全体同学以先进为榜样，努力学习、遵规守纪，共同营造良好的校风学风。',
                    '特此通报。'
                ];
            }
        },
        {
            id: 'hd_relay', cat: 'huodong', name: '接力赛活动通知', title: tAbout('举办学生接力赛', false),
            salute: '各班主任、全体师生：',
            fields: [
                { key: 'd1', label: '比赛日期', type: 'date', def: todayYmd },
                { key: 't1', label: '比赛时间', type: 'time', def: '15:00' },
                { key: 'loc', label: '比赛地点', type: 'text', def: '学校操场' }
            ],
            body: function (v) {
                return [
                    '为增强学生体质，培养团队协作精神，学校决定举办学生接力赛。现将有关事项通知如下：',
                    '一、比赛时间：' + v.d1.cn + v.t1 + '。',
                    '二、比赛地点：' + v.loc + '。',
                    '三、参赛办法：以班级为单位组队，每队男、女各4人，按年级分组比赛。',
                    '四、各班于比赛前2日将参赛名单报政教处，比赛当天提前15分钟到场检录。',
                    '五、比赛期间服从裁判判罚，注意运动安全，身体不适者不得参赛。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'hd_basketball', cat: 'huodong', name: '篮球友谊赛活动通知', title: tAbout('举办班级篮球友谊赛', false),
            salute: '各班主任、全体师生：',
            fields: [
                { key: 'd1', label: '比赛开始日期', type: 'date', def: todayYmd },
                { key: 'd2', label: '比赛结束日期', type: 'date', def: function () { return addDaysYmd(4); } },
                { key: 'loc', label: '比赛地点', type: 'text', def: '学校篮球场' }
            ],
            body: function (v) {
                return [
                    '为丰富学生课余生活，增强班级凝聚力，学校决定举办班级篮球友谊赛。现将有关事项通知如下：',
                    '一、比赛时间：' + v.d1.cn + '至' + v.d2.cn + '，每天下午课外活动时间进行。',
                    '二、比赛地点：' + v.loc + '。',
                    '三、参赛办法：以班级为单位组队，每队队员8至10人，上场5人，按年级分组比赛。',
                    '四、赛制安排：分组循环赛、交叉淘汰赛，具体赛程由体育组另行编排下发。',
                    '五、各班做好队员选拔和安全教育，比赛中服从裁判，尊重对手，不得发生争执。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'hd_tugofwar', cat: 'huodong', name: '拔河比赛活动通知', title: tAbout('举办学生拔河比赛', false),
            salute: '各班主任、全体师生：',
            fields: [
                { key: 'd1', label: '比赛日期', type: 'date', def: todayYmd },
                { key: 't1', label: '比赛时间', type: 'time', def: '15:30' },
                { key: 'loc', label: '比赛地点', type: 'text', def: '学校操场' }
            ],
            body: function (v) {
                return [
                    '为增强学生体质，培养团结协作精神，学校决定举办学生拔河比赛。现将有关事项通知如下：',
                    '一、比赛时间：' + v.d1.cn + v.t1 + '。',
                    '二、比赛地点：' + v.loc + '。',
                    '三、参赛办法：以班级为单位组队，每队15人（男8人、女7人），按年级分组进行。',
                    '四、比赛采用三局两胜制，各班于比赛前1日抽签确定对阵顺序。',
                    '五、各班提前组织学生做好准备活动，比赛中服从裁判，注意安全，防止拉伤。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'hd_children', cat: 'huodong', name: '六一儿童节活动通知', title: tAbout('开展六一儿童节庆祝活动', false),
            salute: '各位家长、各班主任、全体同学：',
            fields: [
                { key: 'd1', label: '活动日期', type: 'date', def: function () { var d = new Date(); return d.getFullYear() + '-06-01'; } },
                { key: 't1', label: '活动时间', type: 'time', def: '08:30' },
                { key: 'loc', label: '活动地点', type: 'text', def: '学校操场' }
            ],
            body: function (v) {
                return [
                    '为让少年儿童度过一个快乐而有意义的节日，学校决定开展六一儿童节庆祝活动。现将有关事项通知如下：',
                    '一、活动时间：' + v.d1.cn + v.t1 + '。',
                    '二、活动地点：' + v.loc + '。',
                    '三、活动内容：入队仪式、文艺表演、游园活动和优秀少先队员表彰。',
                    '四、各班主任组织学生排练节目，于活动前3日将节目单报政教处。',
                    '五、活动期间各班加强安全教育和管理，确保活动安全有序。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'hd_anniversary', cat: 'huodong', name: '建校纪念日活动通知', title: tAbout('开展建校纪念日活动', false),
            salute: '各处室、各班主任、全体师生：',
            fields: [
                { key: 'd1', label: '活动日期', type: 'date', def: function () { var d = new Date(); return d.getFullYear() + '-09-20'; } },
                { key: 'loc', label: '活动地点', type: 'text', def: '学校操场' }
            ],
            body: function (v) {
                return [
                    '为回顾办学历史、传承学校精神，学校决定开展建校纪念日活动。现将有关事项通知如下：',
                    '一、活动时间：' + v.d1.cn + '。',
                    '二、活动地点：' + v.loc + '。',
                    '三、活动内容：校史宣讲、校友座谈、师生文艺演出和优秀校友事迹展。',
                    '四、各处室按分工做好活动筹备和保障工作，各班主任组织学生参加相关活动。',
                    '五、活动期间加强安全管理，确保活动安全有序。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'hd_artshow', cat: 'huodong', name: '文艺汇演活动通知', title: tAbout('举办师生文艺汇演', false),
            salute: '各处室、各班主任、全体师生：',
            fields: [
                { key: 'd1', label: '演出日期', type: 'date', def: todayYmd },
                { key: 't1', label: '演出时间', type: 'time', def: '19:00' },
                { key: 'loc', label: '演出地点', type: 'text', def: '学校操场' }
            ],
            body: function (v) {
                return [
                    '为丰富师生文化生活，展示艺术教育成果，学校决定举办师生文艺汇演。现将有关事项通知如下：',
                    '一、演出时间：' + v.d1.cn + v.t1 + '。',
                    '二、演出地点：' + v.loc + '。',
                    '三、节目要求：各班报送一至两个节目，形式不限，内容健康向上，单个节目时长不超过5分钟。',
                    '四、各班于演出前5日将节目名称、伴奏和演出人员名单报政教处，学校统一审核并组织彩排。',
                    '五、演出当天各班按指定区域就座，保持会场秩序，不得随意走动。',
                    '特此通知。'
                ];
            }
        },
        {
            id: 'rs_appoint', cat: 'bangongshi', name: '任免通知', title: tAbout('××等同志任免职', false),
            salute: '各处室、全体教职工：',
            fields: [
                { key: 'items', label: '任免事项（每行一项）', type: 'textarea', def: '任命××同志为教务处主任；\n免去××同志教务处副主任职务；' },
                { key: 'd1', label: '执行日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                var lines = ['经学校研究决定，现将有关同志任免职情况通知如下：'];
                var cn = ['一、', '二、', '三、', '四、', '五、', '六、', '七、', '八、'];
                var k = 0;
                String(v.items || '').split('\n').forEach(function (s) {
                    if (!s.trim()) return;
                    lines.push((cn[k] || (k + 1) + '. ') + s.trim().replace(/[；;]\s*$/, '') + '。');
                    k++;
                });
                lines.push('以上任免自' + v.d1.cn + '起执行。');
                lines.push('特此通知。');
                return lines;
            }
        },

        /* ========== 请假条（教师版 / 学生版） ========== */
        {
            id: 'ban_leave_t', cat: 'bangongshi', name: '请假条（教师版）', title: '请假条',
            salute: '校领导：',
            signNameKey: 'name', signDateKey: 'd3', signLabel: '请假人：',
            fields: [
                { key: 'name', label: '请假教师', type: 'teacher', def: '' },
                { key: 'dept', label: '所在处室（名册）', type: 'text', def: '' },
                { key: 'type', label: '请假类型', type: 'select', def: '事假', options: ['病假', '事假', '婚假', '产假', '陪产假', '丧假', '公假', '其他'] },
                { key: 'reason', label: '请假事由', type: 'textarea', def: '' },
                { key: 'd1', label: '开始日期', type: 'date', def: todayYmd },
                { key: 'd2', label: '结束日期', type: 'date', def: function () { return addDaysYmd(2); } },
                { key: 'handover', label: '课程及工作交接（选填）', type: 'textarea', def: '已与同年级同学科教师协商代为承担' },
                { key: 'contact', label: '联系电话', type: 'text', def: '' },
                { key: 'd3', label: '申请日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                var n = Math.max(1, dayCount(v.d1.ymd, v.d2.ymd));
                var dept = String(v.dept || '').trim();
                var who = '本人' + (v.name || '　　　　');
                if (dept) who += '，所在处室为' + dept;
                return [
                    who + '，因' + (v.reason || '　　　　') + '，需请' + (v.type || '事假') + '，共' + n + '天。',
                    '请假时间自' + v.d1.cn + '至' + v.d2.cn + '。',
                    '请假期间，本人所承担的课程及工作' + (v.handover || '已妥善安排交接') + '，恳请批准。',
                    '联系电话：' + (v.contact || '　　　　　　') + '。',
                    '此致',
                    '敬礼！'
                ];
            }
        },
        {
            id: 'ban_leave_s', cat: 'bangongshi', name: '请假条（学生版）', title: '请假条',
            salute: '班主任老师：',
            signNameKey: 'student', signDateKey: 'd3', signLabel: '学生：',
            fields: [
                { key: 'grade', label: '年级班级', type: 'class', def: '' },
                { key: 'student', label: '学生姓名', type: 'student', def: '' },
                { key: 'type', label: '请假类型', type: 'select', def: '病假', options: ['病假', '事假', '丧假', '公假', '其他'] },
                { key: 'reason', label: '请假事由', type: 'textarea', def: '' },
                { key: 'd1', label: '开始日期', type: 'date', def: todayYmd },
                { key: 'd2', label: '结束日期', type: 'date', def: function () { return addDaysYmd(1); } },
                { key: 'guardian', label: '家长姓名', type: 'text', def: '' },
                { key: 'contact', label: '家长联系电话', type: 'text', def: '' },
                { key: 'd3', label: '申请日期', type: 'date', def: todayYmd }
            ],
            body: function (v) {
                var n = Math.max(1, dayCount(v.d1.ymd, v.d2.ymd));
                return [
                    '本人' + (v.student || '　　　　') + '，系' + (v.grade || '　　　　') + '学生，因' + (v.reason || '　　　　') + '，需请' + (v.type || '病假') + '，共' + n + '天。',
                    '请假时间自' + v.d1.cn + '至' + v.d2.cn + '。',
                    '请假期间，本人将按要求完成落下的学习任务，注意人身安全，家长已知情并同意，恳请批准。',
                    '家长姓名：' + (v.guardian || '　　　　') + '；联系电话：' + (v.contact || '　　　　　　') + '。',
                    '此致',
                    '敬礼！'
                ];
            }
        },

    ];

    /* 落款处室：仅对内（教职工、班主任、后勤）通知署处室，对外（家长、学生）通知只署学校 */
    var DEPT_MAP = {
        bg_week12_meeting: '办公室',
        zj_recite_competition: '政教处',
        kx_workmeeting: '办公室',
        hy_week: '办公室', hy_month: '办公室', hy_midterm: '办公室', hy_final: '办公室', hy_all: '办公室',
        hy_bzr: '政教处', hy_jiaoyan: '教务处',
        ks_midterm: '教务处', ks_final: '教务处', ks_month: '教务处', ks_kaowu: '教务处', ks_gaijuan: '教务处', ks_room: '教务处',
        ks_makeup: '教务处', ks_contest: '教务处', ks_academic: '教务处', ks_score: '教务处',
        qt_tiaoke: '教务处',
        jw_inspect: '教务处', jw_xueji: '教务处', jw_fudao: '教务处', jw_train: '教务处', jw_sub: '教务处',
        jw_makeup: '教务处', jw_timetable: '教务处', jw_evening: '教务处', jw_book: '教务处',
        zj_duty: '政教处', zj_class: '政教处', zj_appearance: '政教处', zj_theme: '政教处', zj_check: '政教处',
        hq_dorm: '政教处', hq_food: '总务处', hq_repair: '总务处', hq_property: '总务处', hq_env: '总务处', hq_safety: '总务处',
        bg_duty: '办公室',
        ban_shiji: '办公室', ban_study: '办公室', ban_reception: '办公室', ban_vehicle: '办公室', ban_affairs: '办公室',
        ban_leave_t: '办公室', ban_leave_s: '办公室',
        cw_reimburse: '财务处', cw_ledger: '财务处', cw_subsidy: '财务处', cw_refund: '财务处',
        cw_budget: '财务处', cw_asset: '财务处',
        hy_quality: '教务处', hy_safety: '办公室', hy_parent: '政教处',
        ks_review: '教务处', ks_paper: '教务处', ks_graduate: '教务处',
        fj_adjust: '办公室', ban_seal: '办公室', ban_meetingroom: '办公室',
        jw_homework: '教务处', jw_elective: '教务处', jw_plan: '教务处',
        zj_mobile: '政教处', zj_sleep: '政教处', zj_psych: '政教处', zj_traffic: '政教处', zj_honor: '政教处',
        hq_outage: '总务处', hq_gate: '总务处',
        tb_teacher_critic: '办公室', tb_teacher_honor: '办公室',
        tb_student_critic: '政教处', tb_student_honor: '政教处', cf_expel: '政教处',
        rs_appoint: '办公室'
    };

    /* ==================== 公文样式（对照学校公文 docx 规范） ==================== */
    var FANGSONG = "'仿宋_GB2312','FangSong_GB2312','FangSong','仿宋','STFangsong',serif";
    var XBS = "'方正小标宋简体','方正小标宋_GBK','SimSun','宋体',serif";
    var SONG = "'宋体','SimSun','STSong',serif";
    var HEITI = "'黑体','SimHei','Heiti SC','Microsoft YaHei',sans-serif";
    var KAI = "'楷体','KaiTi','STKaiti',serif";
    /** 文件头与公章优先使用内嵌 Base64，避免 file:// 或跨域图片污染导出画布 */
    var DOC_ASSETS = global.SJ_DOC_ASSETS || {};
    function docAssetUrl(name, asset) {
        if (asset && asset.b64) return 'data:image/png;base64,' + asset.b64;
        var rel = (document.location.pathname.indexOf('/pages/') >= 0) ? '../tupian/' + name : 'tupian/' + name;
        try { return new URL(rel, document.baseURI).href; } catch (e) { return rel; }
    }
    var HEAD_IMG_RED = docAssetUrl('红色文件头.png', DOC_ASSETS.headRed);
    var HEAD_IMG_BLUE = docAssetUrl('蓝色文件头.png', DOC_ASSETS.headBlue);
    var SEAL_IMG_RED = docAssetUrl('红色公章.png', DOC_ASSETS.sealRed);
    var SEAL_IMG_BLUE = docAssetUrl('蓝色公章.png', DOC_ASSETS.sealBlue);
    var DOC_CSS = ''
        + '.nd-redhead-img{text-align:center;margin:0 0 30pt 0;}'
        + '.nd-redhead-img img{width:100%;height:auto;display:block;}'
        + '.nd-redhead{font-family:' + XBS + ';color:#d40000;font-size:48px;line-height:1.3;text-align:center;font-weight:bold;letter-spacing:2px;}'
        + '.nd-wenhao{font-family:' + FANGSONG + ';font-size:16pt;line-height:28pt;text-align:center;margin-top:10px;color:#000;}'
        + '.nd-redrule{border:none;border-top:2.5px solid #d40000;margin:12px 0 0 0;}'
        + '.nd-doctitle{font-family:' + SONG + ';font-size:22pt;line-height:1.35;text-align:center;font-weight:bold;margin:0 0 14pt 0;color:#000;}'
        + '.nd-salute{font-family:' + FANGSONG + ';font-size:16pt;line-height:28pt;text-align:left;text-indent:0;font-weight:bold;color:#000;}'
        + '.nd-h1{font-family:' + HEITI + ';font-size:16pt;line-height:28pt;text-align:left;text-indent:2em;font-weight:bold;margin:0;color:#000;}'
        + '.nd-h2{font-family:' + KAI + ';font-size:16pt;line-height:28pt;font-weight:bold;text-indent:2em;margin:0;color:#000;}'
        + '.nd-h3{font-family:' + FANGSONG + ';font-size:16pt;line-height:28pt;font-weight:bold;text-indent:2em;margin:0;color:#000;}'
        + '.nd-lead{font-weight:bold;}'
        + '.nd-lead1{font-family:' + HEITI + ';}'
        + '.nd-lead2{font-family:' + KAI + ';}'
        + '.nd-lead3,.nd-lead4{font-family:' + FANGSONG + ';}'
        + '.nd-para{font-family:' + FANGSONG + ';font-size:16pt;line-height:28pt;text-indent:2em;text-align:justify;color:#000;}'
        + '.nd-table{width:100%;border-collapse:collapse;margin:6pt 0;font-family:' + FANGSONG + ';font-size:16pt;line-height:28pt;color:#000;}'
        + '.nd-table th,.nd-table td{border:1px solid #000;padding:2pt 6pt;text-align:center;vertical-align:middle;font-weight:normal;}'
        + '.nd-table th{font-weight:bold;}'
        + '.nd-sign{margin-top:28pt;text-align:right;padding-right:64pt;}'
        + '.nd-sign-in{display:inline-block;text-align:center;position:relative;}'
        + '.nd-seal{position:absolute;width:96pt;height:96pt;left:50%;top:50%;transform:translate(-50%,-50%);opacity:.45;pointer-events:none;}'
        + '.nd-sign-org,.nd-sign-date{font-family:' + FANGSONG + ';font-size:16pt;line-height:28pt;font-weight:bold;color:#000;}';

    var MODULE_CSS = ''
        + DOC_CSS
        + '.notice-layout{display:flex;gap:16px;align-items:flex-start;}'
        + '.notice-left{flex:0 0 34%;max-width:34%;min-width:260px;}'
        + '.notice-right{flex:1;min-width:810px;overflow-x:auto;overflow-y:visible;padding-bottom:6px;}'
        + '.nd-multi{max-height:118px;overflow:auto;border:1px solid var(--ds-line-2,#ced4da);border-radius:var(--ds-r-2,6px);padding:6px 8px;display:flex;flex-wrap:wrap;gap:4px 12px;background:var(--ds-bg-elev-1,#fff);}'
        + '.nd-multi .nd-chk{font-size:13px;color:var(--ds-text-2,#333);margin:0;cursor:pointer;white-space:nowrap;}'
        + '.nd-periods{max-height:none;}'
        + '.nd-sub-list{max-height:230px;overflow:auto;border:1px solid var(--ds-line-2,#ced4da);border-radius:var(--ds-r-2,6px);padding:6px 10px;background:var(--ds-bg-elev-1,#fff);}'
        + '.nd-sub-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:4px 0;border-bottom:1px dashed var(--ds-line,#eee);}'
        + '.nd-sub-row:last-child{border-bottom:none;}'
        + '.nd-sub-row .nd-sub-pick{font-size:13px;font-weight:600;color:var(--ds-text,#333);margin:0;cursor:pointer;min-width:78px;}'
        + '.nd-sub-row .nd-sub-pts{display:none;flex-wrap:wrap;gap:2px 10px;}'
        + '.nd-sub-row.on .nd-sub-pts{display:flex;}'
        + '.nd-sub-row .nd-sub-pts .nd-chk{font-size:12px;color:var(--ds-text-2,#555);margin:0;cursor:pointer;white-space:nowrap;}'
        + '.nd-sub-ctx{margin:2px 0 6px;padding:6px 8px;background:color-mix(in srgb,var(--ds-info,#3b82f6) 10%,var(--ds-bg-elev-1,#fff));border:1px solid color-mix(in srgb,var(--ds-info,#3b82f6) 35%,transparent);border-radius:var(--ds-r-2,6px);font-size:12px;color:var(--ds-info,#1e40af);line-height:1.8;}'
        + '.nd-sub-ctx.warn{background:color-mix(in srgb,var(--ds-warn,#d5a03f) 12%,var(--ds-bg-elev-1,#fff));border-color:color-mix(in srgb,var(--ds-warn,#d5a03f) 40%,transparent);color:var(--ds-warn,#9a3412);}'
        + '.nd-sub-row .nd-sub-hint{font-size:11px;color:var(--ds-text-3,#94a3b8);white-space:nowrap;}'
        + '.nd-sub-row .nd-sub-hint .tag-cls{display:inline-block;background:color-mix(in srgb,var(--ds-ok,#4fae7d) 16%,transparent);color:var(--ds-ok,#166534);border-radius:8px;padding:0 6px;margin-right:4px;font-weight:600;}'
        + '.nd-sub-row .nd-sub-hint .free{color:var(--ds-ok,#15803d);margin-right:6px;}'
        + '.nd-sub-row .nd-sub-hint .busy{color:var(--ds-danger,#b91c1c);}'
        + '.nd-sub-board{border:1px solid var(--ds-line-2,#ced4da);border-radius:var(--ds-r-2,6px);background:var(--ds-bg-elev-1,#fff);padding:8px 10px;}'
        + '.nd-sub-board-head{display:flex;justify-content:space-between;align-items:center;gap:4px 8px;flex-wrap:wrap;padding-bottom:6px;border-bottom:1px solid var(--ds-line,#eef2f7);font-size:12.5px;color:var(--ds-text-2,#1f4e79);}'
        + '.nd-sub-board-title{min-width:0;line-height:1.6;}'
        + '.nd-sub-board-title b{color:var(--ds-accent,#1677c8);}'
        + '.nd-sub-board-note{flex-shrink:0;font-size:11.5px;color:var(--ds-text-3,#6b7280);}'
        + '.nd-sub-need{display:flex;flex-direction:column;gap:6px;margin-top:7px;}'
        + '.nd-sub-need-row{display:grid;grid-template-columns:46px minmax(0,1fr) 168px;align-items:center;gap:8px;}'
        + '.nd-sub-period{font-size:12.5px;font-weight:700;color:var(--ds-accent,#1677c8);white-space:nowrap;}'
        + '.nd-sub-lesson{font-size:12.5px;color:var(--ds-text,#333);line-height:1.5;word-break:break-all;}'
        + '.nd-sub-assign{min-width:0;}'
        + '.nd-sub-board-tip{margin-top:7px;font-size:12px;color:var(--ds-ok,#15803d);}'
        + '.nd-sub-board-tip.warn{color:var(--ds-warn,#b45309);}'
        + '.nd-sub-match{display:inline-block;margin-left:6px;padding:0 6px;border-radius:9px;font-size:11px;line-height:17px;vertical-align:1px;white-space:nowrap;}'
        + '.nd-sub-match.lv0{background:color-mix(in srgb,var(--ds-ok,#4fae7d) 16%,transparent);color:var(--ds-ok,#15803d);border:1px solid color-mix(in srgb,var(--ds-ok,#4fae7d) 40%,transparent);}'
        + '.nd-sub-match.lv1{background:color-mix(in srgb,var(--ds-warn,#d5a03f) 16%,transparent);color:var(--ds-warn,#b45309);border:1px solid color-mix(in srgb,var(--ds-warn,#d5a03f) 40%,transparent);}'
        + '.nd-sub-match.lv2{background:var(--ds-bg-elev-3,#f2f4f7);color:var(--ds-text-3,#8a8f98);border:1px solid var(--ds-line,#e1e5ea);}'
        + '.nd-sub-subj{display:inline-block;margin-left:4px;padding:0 5px;border-radius:8px;font-size:11px;line-height:16px;background:var(--ds-accent-wash,#eef4fb);color:var(--ds-accent,#1f6fb2);}'
        + '.nd-sub-more{margin-top:4px;border:1px dashed var(--ds-line,#d5dde7);border-radius:var(--ds-r-2,6px);padding:6px 10px;background:var(--ds-bg-elev-2,#fafbfc);}'
        + '.nd-sub-more summary{cursor:pointer;font-size:12.5px;color:var(--ds-text-2,#1f4e79);user-select:none;}'
        + '.nd-sub-more[open] summary{margin-bottom:6px;}'
        + '@media (max-width:720px){.nd-sub-need-row{grid-template-columns:46px minmax(0,1fr);}.nd-sub-assign{grid-column:1 / -1;}}'
        + '.notice-form-scroll{padding-right:4px;}'
        + '.notice-paper{width:794px;min-width:794px;max-width:794px;min-height:1123px;margin:0 auto;background:#fff;box-shadow:0 2px 14px rgba(0,0,0,.18);padding:36px 6% 8%;box-sizing:border-box;}'
        + '.notice-step{font-weight:600;font-size:13.5px;color:var(--ds-text,#1f4e79);margin:14px 0 8px;padding-left:8px;border-left:3px solid var(--ds-accent,#1677c8);}'
        + '.notice-step:first-child{margin-top:0;}'
        + '.notice-tip{font-weight:normal;font-size:12px;color:var(--ds-text-3,#999);}'
        + '.notice-cats{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;}'
        + '.notice-cat-btn{border:1px solid var(--ds-line-2,#cfd8e3);background:var(--ds-bg-elev-2,#f6f8fb);color:var(--ds-text-2,#333);border-radius:16px;padding:4px 12px;font-size:12.5px;cursor:pointer;transition:border-color .14s,color .14s;}'
        + '.notice-cat-btn.active{background:var(--ds-accent,#1677c8);border-color:var(--ds-accent,#1677c8);color:var(--ds-accent-ink,#fff);font-weight:600;}'
        + '.notice-tpls{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;max-height:210px;overflow-y:auto;padding:10px;background:var(--ds-bg-elev-2,#fafbfc);border:1px dashed var(--ds-line,#e0e6ed);border-radius:var(--ds-r-2,6px);margin-bottom:10px;}'
        + '.notice-tpl-btn{border:1px solid var(--ds-line-2,#d9dee6);background:var(--ds-bg-elev-1,#fff);color:var(--ds-text-2,#333);border-radius:var(--ds-r-2,6px);padding:9px 10px;font-size:12.5px;line-height:1.5;min-height:44px;text-align:left;cursor:pointer;transition:border-color .14s,color .14s;}'
        + '.notice-tpl-btn.active{background:var(--ds-accent-wash,#e6f2ff);border-color:var(--ds-accent,#1677c8);color:var(--ds-accent,#1677c8);font-weight:600;}'
        + '.notice-tpl-no{margin-right:4px;font-weight:bold;opacity:.85;}'
        + '#ndBody{font-family:inherit;font-size:13px !important;font-weight:bold;line-height:1.9;min-height:240px;resize:vertical;}'
        + '.nd-toolbar{position:sticky;top:0;z-index:60;background:var(--ds-bg,#fff);padding-top:8px;padding-bottom:8px;flex-shrink:0;}'
        /* 通知页锁定整页：标题与工具栏固定，下方内容区域内部滚动（不支持:has的旧浏览器自动退化为吸顶+整页滚动） */
        + '.app-content:has(> .nd-panel){display:flex;flex-direction:column;overflow:hidden;}'
        + '.app-content:has(> .nd-panel) > .page-header{flex:0 0 auto;}'
        + '.nd-panel{flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden;margin-bottom:0;}'
        + '.nd-panel > .notice-layout{flex:1;min-height:0;overflow-y:auto;padding-right:4px;}'
        + '.nd-tool-label{font-size:12.5px;color:var(--ds-text-3,#555);white-space:nowrap;}'
        + '.nd-tool-group{flex-shrink:0;}'
        + '.nd-tool-group .btn{padding:4px 8px;font-size:12px;}'
        /* 预览跟随主题：深色主题下纸张转深色、文字转浅色；导出 Word / 图片仍按白纸黑字 */
        + '#noticePreview.nd-theme-dark .notice-paper{background:#161b24;box-shadow:0 2px 14px rgba(0,0,0,.55);}'
        + '#noticePreview.nd-theme-dark .notice-paper .nd-wenhao,'
        + '#noticePreview.nd-theme-dark .notice-paper .nd-doctitle,'
        + '#noticePreview.nd-theme-dark .notice-paper .nd-salute,'
        + '#noticePreview.nd-theme-dark .notice-paper .nd-h1,'
        + '#noticePreview.nd-theme-dark .notice-paper .nd-h2,'
        + '#noticePreview.nd-theme-dark .notice-paper .nd-h3,'
        + '#noticePreview.nd-theme-dark .notice-paper .nd-para,'
        + '#noticePreview.nd-theme-dark .notice-paper .nd-table,'
        + '#noticePreview.nd-theme-dark .notice-paper .nd-sign-org,'
        + '#noticePreview.nd-theme-dark .notice-paper .nd-sign-date{color:#e7ecf4;}'
        + '#noticePreview.nd-theme-dark .notice-paper .nd-table th,'
        + '#noticePreview.nd-theme-dark .notice-paper .nd-table td{border-color:#46536a;}'
        + '#noticePreview.nd-theme-dark .notice-paper .nd-redhead{color:#ff6f6f;}'
        + '#noticePreview.nd-theme-dark .notice-paper .nd-seal{opacity:.32;}';

    function injectCss() {
        if ($('#notice-module-style').length) return;
        $('head').append('<style id="notice-module-style">' + MODULE_CSS + '</style>');
    }

    /* ==================== 挂载入口 ==================== */
    function mount($content, opts) {
        opts = opts || {};
        var esc = SJ.Utils.escape;
        var schoolName = (SJ.SCHOOL && SJ.SCHOOL.nameCN) || '学校';
        injectCss();

        var html = ''
            + ''
            + '<div class="panel nd-panel">'
            +   '<div class="panel-toolbar nd-toolbar">'
            +     '<input type="text" class="form-control form-control-sm" id="noticeSearch" style="width:240px;" autocomplete="off" placeholder="搜索通知：放假、考试、家长、代课…">'
            +     '<div id="noticeCats" class="notice-cats" style="margin:0;"></div>'
            +     '<div style="flex:1;"></div>'
            +     '<span id="noticeSearchTip" class="notice-tip"></span>'
            +     '<div class="btn-group btn-group-sm nd-tool-group" id="ndStyleGroup" role="group" title="文件头与公章配套：红头红章＝对外下发/上报，蓝头蓝章＝校内使用">'
            +       '<button type="button" class="btn btn-outline-danger" data-style="red">红头红章</button>'
            +       '<button type="button" class="btn btn-outline-primary" data-style="blue">蓝头蓝章</button>'
            +       '<button type="button" class="btn btn-outline-secondary" data-style="seal-none">仅头</button>'
            +       '<button type="button" class="btn btn-outline-secondary" data-style="none">无</button>'
            +     '</div>'
            +     '<button type="button" class="btn btn-outline-primary btn-sm" id="ndWord">📄 导出 Word</button>'
            +     '<button type="button" class="btn btn-outline-success btn-sm" id="ndImage">🖼️ 导出图片</button>'
            +     '<button type="button" class="btn btn-outline-secondary btn-sm" id="ndCopy">📋 复制文本</button>'
            +   '</div>'
            + '<div class="notice-layout">'
            +   '<div class="notice-left">'
            +     '<div class="notice-step">① 选择通知</div>'
            +     '<div id="noticeTpls" class="notice-tpls"></div>'
            +     '<div class="notice-form-scroll">'
            +       '<div class="notice-step">② 填写关键信息 <span class="notice-tip">（一般只需修改时间，正文自动生成）</span></div>'
            +       '<div id="noticeFields" class="row g-2"></div>'
            +       '<div class="notice-step">③ 检查标题与正文（可手动微调）</div>'
            +       '<div class="mb-2"><label class="form-label" style="font-size:13px;">通知标题</label>'
            +       '<input type="text" class="form-control form-control-sm" id="ndTitle" maxlength="60"></div>'
            +       '<div class="mb-2"><label class="form-label d-flex justify-content-between" style="font-size:13px;width:100%;"><span>正文</span>'
            +       '<span><span id="ndManualBadge" class="badge bg-warning text-dark" style="display:none;">已手动修改</span> '
            +       '<a href="javascript:void(0)" id="ndRegen" style="font-size:12px;">↺ 按模板重新生成</a></span></label>'
            +       '<textarea class="form-control" id="ndBody" rows="13"></textarea></div>'
            +       '<div class="notice-step">④ 落款与版式</div>'
            +       '<div class="row g-2">'
            +         '<div class="col-md-6"><label class="form-label" style="font-size:13px;">落款单位</label>'
            +         '<input type="text" class="form-control form-control-sm" id="ndOrg" maxlength="40"></div>'
            +         '<div class="col-md-6"><label class="form-label" style="font-size:13px;">落款处室（可空，仅对内通知填写）</label>'
            +         '<input type="text" class="form-control form-control-sm" id="ndDept" maxlength="20" placeholder="如：教务处"></div>'
            +         '<div class="col-md-6"><label class="form-label" style="font-size:13px;">成文日期</label>'
            +         '<input type="date" class="form-control form-control-sm" id="ndDate"></div>'
            +         '<div class="col-md-6"><label class="form-label" style="font-size:13px;">文号（可空）</label>'
            +         '<input type="text" class="form-control form-control-sm" id="ndWenhao" maxlength="40" placeholder="如：校办字〔2026〕15号"></div>'
            +       '</div>'
            +       '</div>'
            +   '</div>'
            +   '<div class="notice-right">'
            +     '<div id="noticePreview"></div>'
            +   '</div>'
            + '</div>'
            + '</div>';
        $content.html(html);

        // 预览跟随主题：深色主题下纸张变深、文字变浅；切主题时实时同步
        function syncPreviewTheme() {
            var t = document.documentElement.getAttribute('data-theme') || '';
            $('#noticePreview').toggleClass('nd-theme-dark', t !== 'light');
        }
        syncPreviewTheme();
        if (window.MutationObserver) {
            if (window.__ndThemeObserver) { try { window.__ndThemeObserver.disconnect(); } catch (e) { } }
            window.__ndThemeObserver = new MutationObserver(syncPreviewTheme);
            window.__ndThemeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-accent'] });
        }

        var state = {
            cat: 'zonghe',
            q: '',
            tplId: 'kx_open',
            values: {},
            docTitle: '',
            salute: '',
            bodyText: '',
            org: schoolName,
            dept: '',
            docDate: todayYmd(),
            wenhao: '',
            headType: 'blue',
            sealType: 'blue',
            manual: false,
            subPeriods: 'all'  // 代课安排时段过滤：'all' | 'am' | 'pm'
        };

        function currentTpl() {
            for (var i = 0; i < TEMPLATES.length; i++) if (TEMPLATES[i].id === state.tplId) return TEMPLATES[i];
            return null;
        }

        /* 请假条等个人文书：落款为申请人本人与申请日期，不署学校、不加盖公章 */
        function personalSignInfo() {
            var t = currentTpl();
            if (!t || !t.signNameKey) return null;
            var name = String(state.values[t.signNameKey] || '').trim();
            var ymd = String((t.signDateKey && state.values[t.signDateKey]) || state.docDate || '').trim();
            return { name: name || '申请人', signText: (t.signLabel || '') + (name || '申请人'), date: ymd || todayYmd() };
        }
        /* 个人文书的落款输入框同步为申请人信息并置灰，避免与学校落款混用 */
        function syncSignInputs() {
            var ps = personalSignInfo();
            $('#ndOrg, #ndDept, #ndDate, #ndWenhao').prop('disabled', !!ps);
            if (ps) {
                $('#ndOrg').val(ps.name);
                $('#ndDept').val('');
                $('#ndDate').val(ps.date);
                $('#ndWenhao').val('');
            } else {
                $('#ndOrg').val(state.org);
                $('#ndDept').val(state.dept);
                $('#ndDate').val(state.docDate);
                $('#ndWenhao').val(state.wenhao);
            }
        }

        function renderCats() {
            var h = '';
            var searching = !!String(state.q || '').trim();
            TPL_CATS.forEach(function (c) {
                h += '<button type="button" class="notice-cat-btn' + (!searching && state.cat === c.key ? ' active' : '') + '" data-cat="' + c.key + '">' + esc(c.name) + '</button>';
            });
            $('#noticeCats').html(h);
        }

        /* 「综合」汇总全部模板；其余按落款处室归类，未署处室的归「学校」；
           各分类内按通知名称字数从短到长排序并连续编号 */
        function sortedTplList() {
            return TEMPLATES.map(function (t, i) { return { t: t, i: i }; })
                .filter(function (o) {
                    if (state.cat === 'zonghe') return true;
                    var d = DEPT_MAP[o.t.id] || '';
                    if (state.cat === '学校') return !d;
                    return d === state.cat;
                })
                .sort(function (a, b) {
                    var la = String(a.t.name).replace(/\s/g, '').length;
                    var lb = String(b.t.name).replace(/\s/g, '').length;
                    return la - lb || a.i - b.i;
                });
        }

        /* 智能搜索同义词：输入日常说法也能命中对应公文 */
        var SEARCH_ALIAS = {
            '放假': ['假期', '节假日', '休息', '元旦', '五一', '清明', '中秋', '寒假', '暑假', '月假', '周末', '停课', '调休', '新米节', '泼水节', '和平建设'],
            '假期': ['放假', '节假日', '寒假', '暑假', '周末'],
            '考试': ['期中', '期末', '月考', '补考', '监考', '考场', '试卷', '成绩', '复习', '毕业考试', '学业水平'],
            '收费': ['缴费', '交费', '费用', '伙食费', '学费', '学杂费', '杂费', '校服', '保险', '代收', '退费'],
            '缴费': ['收费', '交费', '费用', '伙食费', '学费', '学杂费'],
            '交费': ['收费', '缴费', '费用', '伙食费', '学费', '学杂费'],
            '学杂费': ['收费', '缴费', '学费', '杂费', '费用'],
            '学费': ['学杂费', '收费', '缴费', '费用'],
            '交钱': ['收费', '缴费', '交费', '费用'],
            '家长': ['家长会', '家长委员会', '致家长'],
            '老师': ['教师', '教职工', '教研', '培训', '任课'],
            '教师': ['老师', '教职工', '教研', '培训', '任课'],
            '学生': ['班级', '班主任', '少先队', '三好学生', '学生'],
            '安全': ['演练', '防溺水', '交通', '排查', '消防', '安全'],
            '卫生': ['消杀', '保洁', '宿舍', '食堂', '卫生'],
            '会议': ['例会', '大会', '会议'],
            '通报': ['批评', '表扬', '表彰', '通报'],
            '请假': ['代课', '调课', '补课'],
            '维修': ['报修', '设施', '水电'],
        };

        function searchTerms(q) {
            var terms = [q];
            Object.keys(SEARCH_ALIAS).forEach(function (k) {
                if (q.indexOf(k) >= 0) terms = terms.concat(SEARCH_ALIAS[k]);
            });
            return terms;
        }

        function renderTplList() {
            var raw = String(state.q || '').trim();
            var words = raw.split(/\s+/).filter(Boolean);
            var q = words.join('');
            var list;
            if (q) {
                /* 搜索时跨全部分类：多个关键词需同时命中；按「名称命中 > 关键词命中」排序 */
                list = [];
                TEMPLATES.forEach(function (t, i) {
                    var idx = t.name + ' ' + (DEPT_MAP[t.id] || '');
                    var hit = words.every(function (w) {
                        if (idx.indexOf(w) >= 0) return true;
                        return searchTerms(w).some(function (a) { return idx.indexOf(a) >= 0; });
                    });
                    if (hit) list.push({ t: t, i: i, s: t.name.indexOf(q) >= 0 ? 0 : 1 });
                });
                list.sort(function (a, b) {
                    return a.s - b.s || a.t.name.length - b.t.name.length || a.i - b.i;
                });
            } else {
                list = sortedTplList();
            }
            var h = '';
            list.forEach(function (o, idx) {
                h += '<button type="button" class="notice-tpl-btn' + (state.tplId === o.t.id ? ' active' : '') + '" data-tpl="' + o.t.id + '">'
                    + '<span class="notice-tpl-no">' + (idx + 1) + '</span>' + esc(o.t.name) + '</button>';
            });
            if (!h) h = '<div class="notice-tip" style="padding:6px 2px;">没有找到相关通知，换个说法试试，如「放假」「考试」「收费」。</div>';
            $('#noticeTpls').html(h);
            $('#noticeSearchTip').text(q ? '找到 ' + list.length + ' 条' : '');
        }

        /* 读取本学期教职工名册，按部门级别从高到低排序。
           是否参与代课以「课程管理」页的代课开关为准；未设置开关时才按职务判断，
           避免把兼任超市/仓库监管工作的任课教师误当成后勤排除 */
        var DEPT_RANK = ['校长', '主管', '办公室', '教务', '政教', '体育', '总务', '财务', '图书', '厨房', '食堂', '超市', '后勤'];
        var TEACHING_POS_KWS = ['教师', '老师', '班主任', '任课', '科任', '教研', '备课', '年级组长', '学科组长'];
        var SUPPORT_POS_KWS = ['厨房', '食堂', '炊事', '厨师', '帮厨', '超市', '保安', '门卫', '保洁', '清洁', '司机', '维修', '水电', '物业', '工勤', '后勤', '宿管', '宿舍阿姨'];
        function deptRankOf(t) {
            var d = (t && t.department) || '';
            for (var i = 0; i < DEPT_RANK.length; i++) {
                if (d.indexOf(DEPT_RANK[i]) !== -1) return i;
            }
            return DEPT_RANK.length;
        }
        function isTeachingStaff(t) {
            // 统一口径：任教类别优先，其次职务/职称；部门（如「财务·超市」）不参与判断
            if (global.SJ && SJ.Utils && SJ.Utils.isTeachingStaff) return SJ.Utils.isTeachingStaff(t);
            return true;
        }
        /* 与课程管理页 isNoTeach 完全一致：noTeach=true 不带课 / false 代课 */
        function isNoTeach(t) {
            if (!t) return true;
            var nt = t.noTeach;
            if (nt === true || nt === 1 || nt === '1' || String(nt).toLowerCase() === 'true') return true;
            if (nt === false || nt === 0 || nt === '0' || String(nt).toLowerCase() === 'false') return false;
            return !isTeachingStaff(t);
        }
        function getTeachers() {
            var list = [];
            try {
                var term = SJ.Utils.getCurrentTerm();
                if (SJ.Dao && typeof SJ.Dao.listByTerm === 'function') {
                    list = SJ.Dao.listByTerm(SJ.KEYS.TEACHERS, term) || [];
                } else {
                    list = (SJ.Store.getJSON(SJ.KEYS.TEACHERS) || []).filter(function (t) {
                        return !t.term || String(t.term) === String(term);
                    });
                }
            } catch (e) { list = []; }
            /* 只保留课程管理中标记为「代课」或未设置但属于任课岗位的教职工 */
            list = list.filter(function (t) { return !isNoTeach(t); });
            return list.sort(function (a, b) {
                var ra = deptRankOf(a), rb = deptRankOf(b);
                if (ra !== rb) return ra - rb;
                return ((a.department || '')).localeCompare(b.department || '', 'zh') || (a.name || '').localeCompare(b.name || '', 'zh-CN');
            });
        }
        /* 学生名册：当前学期在读学生，带「年级班级」标签，供请假条等选择 */
        function getStudents() {
            var list = [], grades = {}, classes = {};
            try {
                var term = SJ.Utils.getCurrentTerm();
                if (SJ.Dao && typeof SJ.Dao.listByTerm === 'function') {
                    list = SJ.Dao.listByTerm(SJ.KEYS.STUDENTS, term) || [];
                    (SJ.Dao.listByTerm(SJ.KEYS.GRADES, term) || []).forEach(function (g) { grades[g.id] = g.name || ''; });
                    (SJ.Dao.listByTerm(SJ.KEYS.CLASSES, term) || []).forEach(function (c) { classes[c.id] = c; });
                } else {
                    list = (SJ.Dao.list(SJ.KEYS.STUDENTS) || []).filter(function (s) { return !s.term || String(s.term) === String(term); });
                    (SJ.Dao.list(SJ.KEYS.GRADES) || []).forEach(function (g) { grades[g.id] = g.name || ''; });
                    (SJ.Dao.list(SJ.KEYS.CLASSES) || []).forEach(function (c) { classes[c.id] = c; });
                }
            } catch (e) { list = []; }
            return list.filter(function (s) { return s && !s.dropout; }).map(function (s) {
                var c = classes[s.classId];
                var gName = c ? (grades[c.gradeId] || '') : (s.gradeName || '');
                var cName = c ? (c.name || '') : (s.className || '');
                return { id: s.id, name: s.name || '', studentNo: s.studentNo || '', classLabel: String(gName + cName).trim(), guardianName: s.guardianName || '', guardianPhone: s.guardianPhone || s.phone || '' };
            }).sort(function (a, b) {
                return (a.classLabel || '').localeCompare(b.classLabel || '', 'zh') || (a.name || '').localeCompare(b.name || '', 'zh-CN');
            });
        }
        /* 年级班级列表：学生请假条先选班级，再选该班学生 */
        function getClassList() {
            var out = [], grades = {}, seen = {};
            try {
                var term = SJ.Utils.getCurrentTerm();
                (SJ.Dao.listByTerm(SJ.KEYS.GRADES, term) || []).forEach(function (g) { grades[g.id] = g.name || ''; });
                (SJ.Dao.listByTerm(SJ.KEYS.CLASSES, term) || []).forEach(function (c) {
                    var label = String((grades[c.gradeId] || '') + (c.name || '')).trim();
                    if (!label || seen[label]) return;
                    seen[label] = 1;
                    out.push({ id: c.id, label: label });
                });
            } catch (e) { out = []; }
            if (!out.length) {
                getStudents().forEach(function (st) {
                    if (!st.classLabel || seen[st.classLabel]) return;
                    seen[st.classLabel] = 1;
                    out.push({ id: st.classLabel, label: st.classLabel });
                });
            }
            return out;
        }
        /* ── 代课智能推荐：依据「课程编排」课表，计算原任课教师当日课程、候选教师忙闲与是否本班任课 ── */
        function subDayIndex(ymd) {
            var d = new Date(ymd + 'T00:00:00');
            if (isNaN(d.getTime())) return -1;
            var w = d.getDay();
            return (w >= 1 && w <= 5) ? w - 1 : -1;   // 周一~周五 → 0~4；周末/无效 → -1
        }
        function buildSubCtx() {
            var ctx = { ok: false, weekend: false, day: -1, term: '', tt: [], need: [], needPeriods: [], needByPeriod: {}, affected: {}, summary: '', clsName: null, subName: null };
            ND_SUB_SUBJ = {};
            var origName = String(state.values.teacher || '').trim();
            var ymd = String(state.values.d1 || '').trim();
            if (!origName || !ymd) return ctx;
            ctx.day = subDayIndex(ymd);
            if (ctx.day < 0) { ctx.weekend = true; return ctx; }
            ctx.term = SJ.Utils.getCurrentTerm();
            var orig = null;
            getTeachers().forEach(function (t) { if ((t.name || '') === origName) orig = t; });
            if (!orig) return ctx;
            try { ctx.tt = SJ.Dao.list(SJ.KEYS.SCHEDULE_TIMETABLE) || []; } catch (e) { ctx.tt = []; }
            var cMap = {}, gMap = {}, sMap = {};
            try { (SJ.Dao.listByTerm(SJ.KEYS.CLASSES, ctx.term) || []).forEach(function (c) { cMap[c.id] = c; }); } catch (e) {}
            try { (SJ.Dao.listByTerm(SJ.KEYS.GRADES, ctx.term) || []).forEach(function (g) { gMap[g.id] = g; }); } catch (e) {}
            try { (SJ.Dao.list(SJ.KEYS.SUBJECTS) || []).forEach(function (s) { sMap[s.id] = s; }); } catch (e) {}
            ctx.clsName = function (cid) { var c = cMap[cid]; return c ? ((gMap[c.gradeId] || { name: '' }).name + c.name) : ''; };
            ctx.subName = function (sid) { var s = sMap[sid]; return s ? s.name : ''; };
            /* 原任课教师当日课程（需代课的节次与班级）：
               固定规则班会(fixedMeeting)/劳动(fixedLabor) 学科类型系统锁死，但教师可换，
               所以原任课教师请假时这两格仍需纳入代课需求 */
            ctx.tt.forEach(function (t) {
                if (t.term !== ctx.term || String(t.teacherId) !== String(orig.id) || t.dayIndex !== ctx.day || t.isSelfStudy) return;
                ctx.need.push({ p: t.periodIndex, classId: t.classId, subjectId: t.subjectId, cls: ctx.clsName(t.classId), sub: ctx.subName(t.subjectId) });
                ctx.affected[t.classId] = true;
            });
            ctx.need.sort(function (a, b) { return a.p - b.p; });
            ctx.needByPeriod = {};
            ctx.need.forEach(function (n) {
                if (!ctx.needByPeriod[n.p]) ctx.needByPeriod[n.p] = [];
                ctx.needByPeriod[n.p].push(n);
            });
            ctx.need.forEach(function (n) { if (ctx.needPeriods.indexOf(n.p) < 0) ctx.needPeriods.push(n.p); });
            /* 正文标注用：第几节 → 学科名（注意 idx=0 是晨读/班会，if (n.p && ...) 会把 0 短路掉） */
            ctx.need.forEach(function (n) {
                if (ctx.needByPeriod[n.p]) {
                    var names = ctx.needByPeriod[n.p].map(function (x) { return x.sub; }).filter(Boolean);
                    if (names.length) ND_SUB_SUBJ[String(n.p)] = names.join('/');
                }
            });
            ctx.ok = true;
            ND_SUB_SUBJ = {}; ND_SUB_CLASS = {};
            ctx.need.forEach(function (n) {
                if (ctx.needByPeriod[n.p]) {
                    var subjs = ctx.needByPeriod[n.p].map(function (x) { return x.sub; }).filter(Boolean);
                    var clsNs = ctx.needByPeriod[n.p].map(function (x) { return x.cls; }).filter(Boolean);
                    if (subjs.length) ND_SUB_SUBJ[String(n.p)] = subjs.join('/');
                    if (clsNs.length) ND_SUB_CLASS[String(n.p)] = clsNs.join('/');
                }
            });
            var dayNames = ['星期一', '星期二', '星期三', '星期四', '星期五'];
            ctx.dayName = dayNames[ctx.day] || '';
            if (ctx.need.length) {
                ctx.summary = origName + '老师 ' + ymd + '（' + dayNames[ctx.day] + '）课程：' +
                    ctx.need.map(function (n) { return '第' + n.p + '节 ' + n.cls + '·' + n.sub; }).join('；');
            } else {
                ctx.summary = origName + '老师 ' + dayNames[ctx.day] + ' 无课表记录，可按实际需要代课的节次手动勾选。';
            }
            return ctx;
        }
        /* 学科相近分组：让代课老师能讲本学科知识点、能辅导，避免「随便找个人看班」 */
        var SUBJECT_FAMILIES = [
            { k: '语文/文科', w: ['语文', '道法', '道德与法治', '品德', '政治', '历史', '地理'] },
            { k: '数学/理科', w: ['数学', '科学', '物理', '化学', '生物'] },
            { k: '英语', w: ['英语'] },
            { k: '缅文', w: ['缅文', '缅语'] },
            { k: '佤文', w: ['佤文', '佤语'] },
            { k: '体育', w: ['体育', '健康', '体能'] },
            { k: '音乐', w: ['音乐', '舞蹈'] },
            { k: '美术', w: ['美术', '书法', '手工', '绘画'] },
            { k: '信息技术', w: ['信息', '计算机', '电脑', '科技'] }
        ];
        function subjectFamily(name) {
            var n = String(name || '');
            for (var i = 0; i < SUBJECT_FAMILIES.length; i++) {
                for (var j = 0; j < SUBJECT_FAMILIES[i].w.length; j++) {
                    if (n.indexOf(SUBJECT_FAMILIES[i].w[j]) >= 0) return SUBJECT_FAMILIES[i].k;
                }
            }
            return '其他';
        }
        /* 候选教师信息：当日各节忙闲 + 所教科目/学科组 + 是否任教受影响班级 + 可代节次 */
        function subCandInfo(ctx, tid) {
            var info = { busy: {}, teachesAffected: false, freeNeeded: [], busyNeeded: [], subjIds: {}, subjNames: [], fams: {} };
            if (!ctx.ok) return info;
            ctx.tt.forEach(function (t) {
                if (t.term !== ctx.term || String(t.teacherId) !== String(tid) || t.isSelfStudy) return;
                if (t.subjectId) {
                    if (!info.subjIds[t.subjectId]) {
                        info.subjIds[t.subjectId] = true;
                        var sn = ctx.subName(t.subjectId);
                        if (sn && info.subjNames.indexOf(sn) < 0) info.subjNames.push(sn);
                    }
                    info.fams[subjectFamily(ctx.subName(t.subjectId))] = true;
                }
                if (ctx.affected[t.classId]) info.teachesAffected = true;
                if (t.dayIndex === ctx.day) info.busy[t.periodIndex] = t;
            });
            ctx.needPeriods.forEach(function (p) {
                if (info.busy[p]) info.busyNeeded.push(info.busy[p]);
                else info.freeNeeded.push(p);
            });
            return info;
        }
        /* 某节课的学科匹配等级：0=同学科（可讲知识点/辅导）1=相近学科 2=其他学科 */
        function subMatchLevel(ctx, info, period) {
            var items = (ctx.needByPeriod || {})[period] || [];
            var level = 2;
            items.forEach(function (n) {
                if (n.subjectId && info.subjIds[n.subjectId]) level = 0;
                else if (level > 1 && info.fams[subjectFamily(ctx.subName(n.subjectId))]) level = 1;
            });
            return level;
        }
        /* 候选教师在本次代课中的最佳学科匹配等级 */
        function subBestLevel(ctx, info) {
            var best = 2;
            ctx.needPeriods.forEach(function (p) {
                best = Math.min(best, subMatchLevel(ctx, info, p));
            });
            return best;
        }
        function subLevelLabel(level) {
            return level === 0 ? '同学科' : (level === 1 ? '相近学科' : '其他学科');
        }
        /* 推荐排序：学科匹配优先，其次当节有空，再次本班任课 */
        function subCandGroup(ctx, info) {
            if (!ctx.ok) return 0;
            if (!ctx.needPeriods.length) return info.teachesAffected ? 0 : 1;
            var lv = subBestLevel(ctx, info);
            var freeAll = info.freeNeeded.length === ctx.needPeriods.length;
            return lv * 4 + (freeAll ? 0 : 2) + (info.teachesAffected ? 0 : 1);
        }
        /* 自动勾选安排：逐节挑选「同学科优先、当节有空」的教师，避开重复堆课
           值格式 张三:1,2;李四:3 */
        function autoSubValue(ctx, candRows) {
            if (!ctx.ok || !ctx.needPeriods.length) return '';
            var used = {}, out = {}, order = [];
            ctx.needPeriods.forEach(function (p) {
                var best = null, bestScore = null;
                candRows.forEach(function (cr) {
                    if (cr.info.busy[p]) return;                 // 本节有课，需调课，自动安排不选
                    var lv = subMatchLevel(ctx, cr.info, p);
                    var score = [lv * 10 + (cr.info.teachesAffected ? 0 : 2) + (used[cr.t.name] || 0) * 3, cr.t.name || ''];
                    if (!bestScore || score[0] < bestScore[0] || (score[0] === bestScore[0] && score[1] < bestScore[1])) {
                        best = cr; bestScore = score;
                    }
                });
                if (!best) return;
                var nm = best.t.name || '';
                used[nm] = (used[nm] || 0) + 1;
                if (!out[nm]) { out[nm] = []; order.push(nm); }
                out[nm].push(p);
            });
            return order.map(function (n) { return n + ':' + out[n].join(','); }).join(';');
        }
        /* 逐节代课教师下拉：按学科匹配分组，有课的放最后一组提示需调课 */
        function subAssignOptions(ctx, candRows, period, selected) {
            var groups = { 0: [], 1: [], 2: [] }, busy = [];
            candRows.forEach(function (cr) {
                var name = cr.t.name || '';
                var subjLbl = cr.info.subjNames.length ? '（' + cr.info.subjNames.slice(0, 2).join('/') + '）' : '';
                var tag = cr.info.teachesAffected ? '·本班任课' : '';
                var b = cr.info.busy[period];
                if (b) {
                    busy.push({ v: name, l: name + subjLbl + tag + ' · 有课：第' + b.periodIndex + '节 ' + ctx.clsName(b.classId) + '·' + ctx.subName(b.subjectId) });
                } else {
                    var lv = subMatchLevel(ctx, cr.info, period);
                    groups[lv].push({ v: name, l: name + subjLbl + tag, lv: lv });
                }
            });
            function opts(list) {
                return list.map(function (o) {
                    return '<option value="' + esc(o.v) + '"' + (o.lv !== undefined ? ' data-lv="' + o.lv + '"' : '')
                        + (selected === o.v ? ' selected' : '') + ' title="' + esc(o.l) + '">' + esc(o.l) + '</option>';
                }).join('');
            }
            var h = '<option value="">— 未安排 —</option>';
            [[0, '同学科 · 本节有空'], [1, '相近学科 · 本节有空'], [2, '其他学科 · 本节有空']].forEach(function (g) {
                if (groups[g[0]].length) h += '<optgroup label="' + g[1] + '">' + opts(groups[g[0]]) + '</optgroup>';
            });
            if (busy.length) h += '<optgroup label="本节有课（需调课）">' + opts(busy) + '</optgroup>';
            return h;
        }
        /* 逐节安排表：每节课一行，自动预选推荐代课教师，可逐节修改 */
        function subBoardHtml(ctx, candRows, pickedMap) {
            var assignByPeriod = {};
            Object.keys(pickedMap).forEach(function (name) {
                String(pickedMap[name] || '').split(',').filter(Boolean).forEach(function (p) { assignByPeriod[p] = name; });
            });
            var needByPeriod = {};
            ctx.need.forEach(function (n) {
                if (!needByPeriod[n.p]) needByPeriod[n.p] = [];
                needByPeriod[n.p].push(n);
            });
            // 按 state.subPeriods 过滤显示的节次：上午=晨读+1-4节(p 0-4)，下午=5-8节(含晚自习)
            var filteredPeriods = ctx.needPeriods;
            if (state.subPeriods === 'am') filteredPeriods = ctx.needPeriods.filter(function (p) { return p <= 4; });
            else if (state.subPeriods === 'pm') filteredPeriods = ctx.needPeriods.filter(function (p) { return p >= 5; });
            var h = '<div class="nd-sub-board">';
            h += '<div class="nd-sub-board-head"><span class="nd-sub-board-title">📅 ' + esc(String(state.values.d1 || ''))
                + (ctx.dayName ? '（' + esc(ctx.dayName) + '）' : '') + ' · '
                + (String(state.values.teacher || '').trim() ? '<b>' + esc(String(state.values.teacher).trim()) + '</b>老师 ' : '')
                + '需代课 <b>' + ctx.needPeriods.length + '</b> 节</span>'
                + '<div class="btn-group btn-group-sm nd-sub-periods" style="display:inline-flex;margin-left:8px;">'
                + '<button type="button" class="btn btn-sm ' + (state.subPeriods === 'all' ? 'btn-primary' : 'btn-outline-secondary') + '" data-speriods="all">全部</button>'
                + '<button type="button" class="btn btn-sm ' + (state.subPeriods === 'am' ? 'btn-primary' : 'btn-outline-secondary') + '" data-speriods="am">🌅 上午</button>'
                + '<button type="button" class="btn btn-sm ' + (state.subPeriods === 'pm' ? 'btn-primary' : 'btn-outline-secondary') + '" data-speriods="pm">🌇 下午</button>'
                + '</div>'
                + '<span class="nd-sub-board-note">已按「同学科优先」自动勾选，可逐节修改</span></div>';
            h += '<div class="nd-sub-need">';
            filteredPeriods.forEach(function (p) {
                var items = needByPeriod[p] || [];
                var lesson = items.map(function (n) { return esc(n.cls) + '·' + esc(n.sub); }).join('、');
                /* 当前安排教师的学科匹配提示，方便判断能否讲知识点、做辅导 */
                var curName = assignByPeriod[p] || '';
                var curRow = null;
                if (curName) {
                    candRows.forEach(function (cr) { if ((cr.t.name || '') === curName) curRow = cr; });
                }
                var tag = '';
                if (curRow) {
                    var lv = subMatchLevel(ctx, curRow.info, p);
                    tag = '<span class="nd-sub-match lv' + lv + '" title="' + (lv === 0 ? '该教师任教同一学科，可讲知识点并辅导' : (lv === 1 ? '该教师任教相近学科，可讲解相关知识点' : '该教师非本学科，建议仅安排看班/自习')) + '">' + subLevelLabel(lv) + '</span>';
                }
                h += '<div class="nd-sub-need-row">'
                    + '<span class="nd-sub-period">' + periodLabel(p, lesson) + '</span>'
                    + '<span class="nd-sub-lesson">' + (lesson || '—') + tag + '</span>'
                    + '<select class="form-select form-select-sm nd-sub-assign" data-period="' + p + '">'
                    + subAssignOptions(ctx, candRows, p, assignByPeriod[p]) + '</select></div>';
            });
            h += '</div>';
            var unassigned = ctx.needPeriods.filter(function (p) { return !assignByPeriod[p]; });
            if (unassigned.length) {
                h += '<div class="nd-sub-board-tip warn">⚠️ ' + unassigned.map(periodLabel).join('、') + '暂无空闲同学科教师，已留空，请手动选择或安排调课。</div>';
            } else {
                h += '<div class="nd-sub-board-tip">✅ 已按学科相近自动安排完毕；下拉框按「同学科 → 相近学科 → 其他学科」分组。</div>';
            }
            return h + '</div>';
        }

        function renderFields() {
            var t = currentTpl();
            var h = '';
            var teachers = null, students = null;
            (t.fields || []).forEach(function (f) {
                /* 代课教师及节次：须先选定原任课教师后才显示 */
                if (f.key === 'sub' && !String(state.values.teacher || '').trim()) {
                    h += '<div class="col-12 nd-field">'
                        + '<label class="form-label" style="font-size:13px;">' + esc(f.label) + '</label>'
                        + '<div class="text-muted" style="font-size:12px;">请先选择请假教师，再设置代课安排。</div></div>';
                    return;
                }
                var val = state.values[f.key] !== undefined ? state.values[f.key] : '';
                var isTa = f.type === 'textarea';
                var isWide = isTa || f.type === 'teachers' || f.type === 'periods' || f.wide;
                h += '<div class="' + (isWide ? 'col-12' : 'col-md-4') + ' nd-field">'
                    + '<label class="form-label" style="font-size:13px;">' + esc(f.label) + '</label>';
                if (isTa) {
                    h += '<textarea class="form-control form-control-sm" rows="4" style="font-family:monospace;" data-fkey="' + f.key + '">' + esc(String(val)) + '</textarea>';
                } else if (f.type === 'class') {
                    if (!students) students = getStudents();
                    if (!students.length) {
                        h += '<input type="text" class="form-control form-control-sm" data-fkey="' + f.key + '" value="' + esc(String(val)) + '" placeholder="学生名册暂无数据，请手动填写">';
                    } else {
                        var clsList = getClassList();
                        var curCls = String(val || '');
                        var optCls = '<option value="">-- 请选择年级班级 --</option>';
                        clsList.forEach(function (c) {
                            optCls += '<option value="' + esc(c.label) + '"' + (curCls === c.label ? ' selected' : '') + '>' + esc(c.label) + '</option>';
                        });
                        h += '<select class="form-select form-select-sm" data-fkey="' + f.key + '">' + optCls + '</select>';
                    }
                } else if (f.type === 'student') {
                    if (!students) students = getStudents();
                    var selectedCls = String(state.values.grade || '');
                    if (!students.length) {
                        h += '<input type="text" class="form-control form-control-sm" data-fkey="' + f.key + '" value="' + esc(String(val)) + '" placeholder="学生名册暂无数据，请手动填写">';
                    } else if (!selectedCls) {
                        h += '<select class="form-select form-select-sm" data-fkey="' + f.key + '" disabled><option value="">请先选择年级班级</option></select>';
                    } else {
                        var pool = students.filter(function (st) { return st.classLabel === selectedCls; });
                        var pickedId = String(state.values.studentId || '');
                        var optStu = '<option value="">-- 请选择 --</option>';
                        pool.forEach(function (st) {
                            var sel = pickedId ? (String(st.id) === pickedId) : (String(val || '') === (st.name || ''));
                            optStu += '<option value="' + esc(st.name || '') + '" data-id="' + esc(st.id || '') + '" data-guardian="' + esc(st.guardianName || '') + '" data-phone="' + esc(st.guardianPhone || '') + '"' + (sel ? ' selected' : '') + '>' + esc(st.name || '') + '</option>';
                        });
                        h += '<select class="form-select form-select-sm" data-fkey="' + f.key + '">' + optStu + '</select>';
                    }
                } else if (f.type === 'teacher' || f.type === 'teachers') {
                    if (!teachers) teachers = getTeachers();
                    var picked = String(val || '').split(',').filter(Boolean);
                    if (f.type === 'teacher') {
                        var opt = SJ.Utils.staffOptionGroups(teachers, { value: function (tt) { return tt.name || ''; }, selected: picked[0] || '', placeholder: '-- 请选择 --' });
                        h += '<select class="form-select form-select-sm" data-fkey="' + f.key + '">' + opt + '</select>';
                    } else {
                        /* 排除已选的原任课教师 */
                        var origName = String(state.values.teacher || '').trim();
                        var subList = teachers.filter(function (tt) { return (tt.name || '') !== origName; });
                        if (!subList.length) {
                            h += '<div class="text-muted" style="font-size:12px;">暂无可选代课教师。</div>';
                        } else {
                            /* 代课智能推荐上下文（仅「代课安排」字段）：按课表排序+标注忙闲 */
                            var ctx2 = (f.key === 'sub') ? buildSubCtx() : { ok: false };
                            var pickedMap = {};
                            String(val || '').split(';').forEach(function (item) {
                                if (!item) return;
                                var p = item.split(':');
                                if (p[0]) pickedMap[p[0].trim()] = p[1] || '';
                            });
                            /* 排序：学科匹配优先（同学科→相近学科→其他），再按当节是否全有空、是否本班任课 */
                            var candRows = subList.map(function (tt) {
                                var info = subCandInfo(ctx2, tt.id);
                                return { t: tt, info: info, grp: subCandGroup(ctx2, info) };
                            });
                            candRows.sort(function (a, b) {
                                return a.grp - b.grp || (a.t.name || '').localeCompare(b.t.name || '', 'zh-CN');
                            });
                            /* 清理已不可选的代课教师（如课程管理中已设为「不带课」） */
                            if (f.key === 'sub') {
                                var validNames = {};
                                candRows.forEach(function (cr) { validNames[cr.t.name || ''] = true; });
                                var kept = {};
                                var keptStr = [];
                                Object.keys(pickedMap).forEach(function (name) {
                                    if (!validNames[name]) return;
                                    kept[name] = pickedMap[name];
                                    keptStr.push(name + ':' + pickedMap[name]);
                                });
                                if (keptStr.join(';') !== String(val || '')) {
                                    state.values[f.key] = keptStr.join(';');
                                    val = state.values[f.key];
                                    pickedMap = kept;
                                }
                            }
                            /* 自动勾选安排：课表可算且尚未安排时，按推荐顺序自动填满有空节次 */
                            if (f.key === 'sub' && ctx2.ok && ctx2.needPeriods.length && !String(val || '').trim()) {
                                var autoVal = autoSubValue(ctx2, candRows);
                                if (autoVal) {
                                    state.values[f.key] = autoVal;
                                    val = autoVal;
                                    pickedMap = {};
                                    String(autoVal).split(';').forEach(function (item) {
                                        if (!item) return;
                                        var p = item.split(':');
                                        if (p[0]) pickedMap[p[0].trim()] = p[1] || '';
                                    });
                                }
                            }
                            if (f.key === 'sub' && ctx2.ok && ctx2.needPeriods.length) {
                                /* 逐节安排表：原任课教师当天每节课一行，自动预选代课教师，可逐节修改 */
                                h += subBoardHtml(ctx2, candRows, pickedMap);
                            } else {
                                /* 无课表上下文：给出简洁提示；手动勾选默认折叠，避免几十人×7节信息过载 */
                                if (f.key === 'sub') {
                                    if (ctx2.weekend) {
                                        h += '<div class="nd-sub-ctx warn">⚠️ 所选代课日期为周末或无效日期，课表无课程安排，请修改代课日期。</div>';
                                    } else if (ctx2.ok) {
                                        h += '<div class="nd-sub-ctx">📅 ' + esc(origName) + '老师当天无课表记录，无需代课；如需安排，可展开手动选择。</div>';
                                    } else {
                                        h += '<div class="nd-sub-ctx">📅 选择原任课教师和代课日期后，将按课表自动推荐并勾选代课安排。</div>';
                                    }
                                }
                                var manualRows = '';
                                candRows.forEach(function (cr) {
                                    var name = cr.t.name || '';
                                    var on = pickedMap.hasOwnProperty(name);
                                    var ps = (pickedMap[name] || '').split(',').filter(Boolean);
                                    var subjLbl = cr.info.subjNames.length ? ' <span class="nd-sub-subj">' + esc(cr.info.subjNames.slice(0, 2).join('/')) + '</span>' : '';
                                    manualRows += '<div class="nd-sub-row' + (on ? ' on' : '') + '" data-name="' + esc(name) + '" data-autops="' + cr.info.freeNeeded.join(',') + '">'
                                        + '<label class="nd-chk nd-sub-pick"><input type="checkbox" class="nd-sub-main" value="' + esc(name) + '"' + (on ? ' checked' : '') + '> ' + esc(name) + subjLbl + '</label>'
                                        + '<span class="nd-sub-pts">';
                                    for (var n = 1; n <= 7; n++) {
                                        manualRows += '<label class="nd-chk"><input type="checkbox" class="nd-sub-p" value="' + n + '"' + (ps.indexOf(String(n)) >= 0 ? ' checked' : '') + (on ? '' : ' disabled') + '> 第' + n + '节</label>';
                                    }
                                    manualRows += '</span></div>';
                                });
                                h += '<details class="nd-sub-more"><summary>手动选择代课教师及节次</summary>'
                                    + '<div class="nd-sub-list" data-fkey="' + f.key + '">' + manualRows + '</div></details>';
                            }
                        }
                    }
                } else if (f.type === 'select') {
                    var opts2 = (typeof f.options === 'function') ? (f.options() || []) : (f.options || []);
                    var cur2 = String(val || '');
                    var oh = '', hasCur2 = false;
                    opts2.forEach(function (o) {
                        var ov = (o && typeof o === 'object') ? String(o.value) : String(o);
                        var ol = (o && typeof o === 'object') ? String(o.label) : String(o);
                        if (ov === cur2) hasCur2 = true;
                        oh += '<option value="' + esc(ov) + '"' + (ov === cur2 ? ' selected' : '') + '>' + esc(ol) + '</option>';
                    });
                    /* 调出旧通知时，考试名称可能已不在考试类型里：保留该值，避免下拉显示与实际内容不符 */
                    if (cur2 && !hasCur2) oh = '<option value="' + esc(cur2) + '" selected>' + esc(cur2) + '</option>' + oh;
                    h += '<select class="form-select form-select-sm" data-fkey="' + f.key + '">' + oh + '</select>';
                } else if (f.type === 'checkbox') {
                    h += '<label class="nd-chk" style="padding-top:4px;">'
                        + '<input type="checkbox" class="nd-invig-check" data-fkey="' + f.key + '"' + (String(val) === '1' ? ' checked' : '') + '> '
                        + (f.key === 'grading' ? '是（勾选后正文与导出文件里自动生成阅卷安排表）' : '是（勾选后正文与导出文件里自动生成监考表）') + '</label>';
                } else if (f.type === 'periods') {
                    var ps = String(val || '').split(',').filter(Boolean);
                    h += '<div class="nd-multi nd-periods" data-fkey="' + f.key + '">';
                    for (var n = 1; n <= 7; n++) {
                        h += '<label class="nd-chk"><input type="checkbox" value="' + n + '"' + (ps.indexOf(String(n)) >= 0 ? ' checked' : '') + '> 第' + n + '节</label>';
                    }
                    h += '</div>';
                } else if (f.type === 'text') {
                    /* 文本字段用可纵向拖拽的 textarea：内容多时可上下拉动调大，日期/时间等仍用原生 input */
                    h += '<textarea class="form-control form-control-sm nd-text-input" rows="1" data-fkey="' + f.key + '">' + esc(String(val)) + '</textarea>';
                } else {
                    h += '<input type="' + f.type + '" class="form-control form-control-sm" data-fkey="' + f.key + '" value="' + esc(String(val)) + '">';
                }
                h += '</div>';
            });
            if (!(t.fields || []).length) h = '<div class="col-12 text-muted" style="font-size:13px;">该模板无需填写信息，直接在下方编辑正文即可。</div>';
            $('#noticeFields').html(h);
        }

        function regenDoc() {
            var t = currentTpl();
            if (!t) return;
            var v = { school: schoolName, year: new Date().getFullYear(), subPeriods: state.subPeriods };
            (t.fields || []).forEach(function (f) {
                var val = state.values[f.key];
                v[f.key] = (f.type === 'date') ? dv(val) : (val === undefined || val === null ? '' : String(val));
            });
            state.docTitle = (typeof t.title === 'function' ? t.title(v) : t.title) || '通知';
            state.salute = (typeof t.salute === 'function' ? t.salute(v) : t.salute) || '';
            state.bodyText = ndBodyLines((state.salute ? state.salute + '\n' : '') + t.body(v).join('\n')).join('\n');
            $('#ndTitle').val(state.docTitle);
            $('#ndBody').val(state.bodyText);
            $('#ndManualBadge').hide();
            syncSignInputs();
            renderPreview();
        }

        function selectTpl(id) {
            state.tplId = id;
            var t = currentTpl();
            state.values = {};
            (t.fields || []).forEach(function (f) {
                state.values[f.key] = (typeof f.def === 'function') ? f.def() : (f.def !== undefined ? f.def : '');
            });
            if (t.docDate) state.docDate = t.docDate;
            $('#ndOrg').val(state.org);
            state.dept = t.dept || DEPT_MAP[t.id] || '';
            $('#ndDept').val(state.dept);
            state.manual = false;
            renderTplList();
            renderFields();
            regenDoc();
        }

        /* 表格行：“日期|上午|下午”，首行为表头，单元格内“；”分行 */
        function ndTableCells(line) {
            return line.trim().replace(/^[|｜]/, '').replace(/[|｜]$/, '').split(/[|｜]/).map(function (c) { return c.trim(); });
        }
        function isTableLine(s) { return s.indexOf('|') >= 0 || s.indexOf('｜') >= 0; }
        // 约定：表头为「批改班级」的列保持整段显示，单元格内的「；」不渲染为换行（其余表格维持原行为）
        function ndCellHtml(c, keepInline) {
            if (keepInline) return esc(c);
            return c.split('；').map(function (s) { return esc(s.trim()); }).join('<br>');
        }
        function ndTableHtml(rows) {
            var noBreak = (rows[0] || []).map(function (hd) { return hd === '批改班级'; });
            var h = '<table class="nd-table">';
            rows.forEach(function (cells, ri) {
                h += '<tr>';
                cells.forEach(function (c, ci) {
                    h += (ri === 0 ? '<th>' : '<td>') + ndCellHtml(c, noBreak[ci]) + (ri === 0 ? '</th>' : '</td>');
                });
                h += '</tr>';
            });
            return h + '</table>';
        }

        function isSaluteLine(s) {
            return /：$/.test(s) && s.length <= 30
                && !/如下/.test(s)
                && !/^[一二三四五六七八九十]+、/.test(s)
                && !/^（/.test(s)
                && !/^[0-9０-９]+[.．、]/.test(s);
        }
        /* 「敬礼！」须另起一行顶格书写，不能按正文首行缩进 */
        function isJingLiLine(s) {
            return /^敬礼[！!。.]?$/.test(s);
        }

        function buildDocInner() {
            var h = '';
            var headImg = state.headType === 'blue' ? HEAD_IMG_BLUE : (state.headType === 'red' ? HEAD_IMG_RED : '');
            if (headImg) {
                h += '<div class="nd-redhead-img"><img src="' + esc(headImg) + '" alt="' + esc(schoolName) + '文件头"></div>';
                if (state.wenhao) h += '<div class="nd-wenhao">' + esc(state.wenhao) + '</div>';
            }
            h += '<div class="nd-doctitle">' + esc(state.docTitle || '通知') + '</div>';
            var lines = ndBodyLines(state.bodyText);
            for (var i = 0; i < lines.length; i++) {
                var s = lines[i].replace(/\s+$/g, '').trim();
                if (!s) continue;
                if (isTableLine(s)) {
                    var rows = [];
                    while (i < lines.length && isTableLine(lines[i].trim())) {
                        var cells = ndTableCells(lines[i]);
                        if (cells.join('').trim()) rows.push(cells);
                        i++;
                    }
                    i--;
                    if (rows.length) h += ndTableHtml(rows);
                    continue;
                }
                var lv = ndLineLevel(s);
                if (lv) {
                    var cls = 'nd-h' + (lv.lvl === 4 ? 3 : lv.lvl);
                    if (!lv.rest) h += '<div class="' + cls + '">' + esc(lv.head) + '</div>';
                    else h += '<div class="nd-para"><span class="nd-lead nd-lead' + lv.lvl + '">' + esc(lv.head) + '</span>' + esc(lv.rest) + '</div>';
                    continue;
                }
                if (isJingLiLine(s)) h += '<div class="nd-para" style="text-indent:0;">' + esc(s) + '</div>';
                else if (isSaluteLine(s)) h += '<div class="nd-salute">' + esc(s) + '</div>';
                else h += '<div class="nd-para">' + esc(s) + '</div>';
            }
            var ps = personalSignInfo();
            var sealImg = ps ? '' : (state.sealType === 'blue' ? SEAL_IMG_BLUE : (state.sealType === 'red' ? SEAL_IMG_RED : ''));
            h += '<div class="nd-sign"><div class="nd-sign-in">'
                + (sealImg ? '<img class="nd-seal" src="' + esc(sealImg) + '" alt="公章">' : '')
                + '<div class="nd-sign-org">' + esc(ps ? ps.signText : (state.org || schoolName)) + '</div>';
            if (!ps && state.dept) h += '<div class="nd-sign-org">' + esc(state.dept) + '</div>';
            h += '<div class="nd-sign-date">' + esc(dateCN(ps ? ps.date : state.docDate)) + '</div>'
                + '</div></div>';
            return h;
        }

        /* ==================== 导出 Word（docx.js·公文格式 GB/T 9704—2012） ==================== */
        /* 标题2号宋体加粗居中；主送机关仿宋3号加粗顶格；一级标题黑体3号；
           二级标题楷体3号加粗；三级标题（1.／（1））仿宋3号加粗；
           正文仿宋3号、固定行距28磅、首行缩进2字符；落款右对齐；
           页边距上37/下35/左28/右26mm；内嵌学校文件头与页码 */
        function exportDocx() {
            var D = window.docx;
            if (!D || !D.Document || !D.Packer) { SJ.Utils.alert('Word 组件未加载，请刷新页面后重试', 'warning'); return; }
            var AT = D.AlignmentType;
            var F_BODY = { ascii: 'Times New Roman', eastAsia: '仿宋', hAnsi: 'Times New Roman', cs: 'Times New Roman' };
            var F_TITLE = { ascii: 'Times New Roman', eastAsia: '宋体', hAnsi: 'Times New Roman', cs: 'Times New Roman' };
            var F_H1 = { ascii: 'Times New Roman', eastAsia: '黑体', hAnsi: 'Times New Roman', cs: 'Times New Roman' };
            var F_H2 = { ascii: 'Times New Roman', eastAsia: '楷体', hAnsi: 'Times New Roman', cs: 'Times New Roman' };
            var LINE = 560;

            function wr(text, font, size, bold) {
                var o = { text: String(text == null ? '' : text), font: font || F_BODY, size: size || 32 };
                if (bold) o.bold = true;
                return new D.TextRun(o);
            }
            function para(text, opts) {
                opts = opts || {};
                var p = {
                    alignment: opts.align || AT.JUSTIFIED,
                    spacing: { line: opts.line || LINE, lineRule: 'exact', before: opts.before || 0, after: opts.after || 0 },
                    children: [wr(text, opts.font, opts.size, opts.bold)]
                };
                if (opts.indent) p.indent = opts.indent;
                return new D.Paragraph(p);
            }
            function pTitle(t) {
                return new D.Paragraph({ alignment: AT.CENTER, spacing: { before: 120, after: 240, line: 600, lineRule: 'exact' }, children: [wr(t, F_TITLE, 44, true)] });
            }
            function pBlank(h) { return new D.Paragraph({ spacing: { line: h || 280, lineRule: 'exact' }, children: [] }); }
            function tcell(text, opts) {
                opts = opts || {};
                var ps = String(text == null ? '' : text).split('\n').map(function (t) {
                    return new D.Paragraph({
                        alignment: opts.align || AT.CENTER,
                        spacing: { before: 20, after: 20, line: 280, lineRule: 'auto' },
                        children: [wr(t, opts.bold ? F_TITLE : F_BODY, 28, !!opts.bold)]
                    });
                });
                var c = { verticalAlign: 'center', children: ps };
                if (opts.shading) c.shading = { fill: opts.shading, type: 'clear', color: 'auto' };
                return new D.TableCell(c);
            }

            function b64Bytes(b64) {
                var bin = atob(b64), bytes = new Uint8Array(bin.length);
                for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                return bytes;
            }
            var ch = [];
            var DA = window.SJ_DOC_ASSETS || {};
            if (state.headType) {
                var headAsset = state.headType === 'blue' ? DA.headBlue : DA.headRed;
                var headRun = null;
                if (headAsset && headAsset.b64 && D.ImageRun) {
                    try {
                        headRun = new D.ImageRun({ data: b64Bytes(headAsset.b64), type: 'png', transformation: { width: 590, height: 124 } });
                    } catch (e) { headRun = null; }
                }
                if (headRun) {
                    ch.push(new D.Paragraph({ alignment: AT.CENTER, spacing: { before: 0, after: 600 }, children: [headRun] }));
                } else {
                    var headColor = state.headType === 'blue' ? '0000CC' : 'D40000';
                    ch.push(new D.Paragraph({ alignment: AT.CENTER, spacing: { line: 600, lineRule: 'exact', after: 600 }, children: [new D.TextRun({ text: schoolName + '文件', font: F_TITLE, size: 56, bold: true, color: headColor })] }));
                }
                if (state.wenhao) ch.push(new D.Paragraph({ alignment: AT.CENTER, spacing: { line: 480, lineRule: 'exact', after: 60 }, children: [wr(state.wenhao, F_BODY, 32)] }));
            }
            ch.push(pTitle(state.docTitle || '通知'));

            var lines = ndBodyLines(state.bodyText);
            var one = { style: 'single', size: 6, color: '000000' };
            for (var i = 0; i < lines.length; i++) {
                var s = lines[i].replace(/\s+$/g, '').trim();
                if (!s) continue;
                if (isTableLine(s)) {
                    var rows = [];
                    while (i < lines.length && isTableLine(lines[i].trim())) {
                        var cells = ndTableCells(lines[i]);
                        if (cells.join('').trim()) rows.push(cells);
                        i++;
                    }
                    i--;
                    if (rows.length) {
                        var maxCols = rows.reduce(function (m, cs) { return Math.max(m, cs.length); }, 0) || 3;
                        var colW = [2700, 3072, 3072];
                        if (maxCols === 5) {
                            colW = [1500, 1600, 2500, 800, 2500];
                        } else if (maxCols !== 3) {
                            var w0 = Math.floor(8844 / maxCols);
                            colW = [];
                            for (var k = 0; k < maxCols; k++) colW.push(w0);
                        }
                        ch.push(new D.Table({
                            width: { size: 100, type: D.WidthType.PERCENTAGE },
                            columnWidths: colW,
                            borders: { top: one, bottom: one, left: one, right: one, insideHorizontal: one, insideVertical: one },
                            rows: (function () {
                                // 与 HTML 预览一致：「批改班级」列的「；」不换行
                                var noBreak = (rows[0] || []).map(function (hd) { return hd === '批改班级'; });
                                return rows.map(function (cs, ri) {
                                    return new D.TableRow({ tableHeader: ri === 0, children: cs.map(function (c, ci) {
                                        return tcell(noBreak[ci] ? c : c.replace(/；/g, '\n'), { bold: ri === 0, shading: ri === 0 ? 'F2F2F2' : null });
                                    }) });
                                });
                            })()
                        }));
                        ch.push(pBlank(120));
                    }
                    continue;
                }
                var lv = ndLineLevel(s);
                if (lv) {
                    var hf = lv.lvl === 1 ? F_H1 : (lv.lvl === 2 ? F_H2 : F_BODY);
                    if (!lv.rest) {
                        ch.push(para(s, { font: hf, bold: true, indent: { firstLine: 640 }, before: lv.lvl === 1 ? 60 : 30 }));
                    } else {
                        ch.push(new D.Paragraph({
                            alignment: AT.JUSTIFIED,
                            spacing: { line: LINE, lineRule: 'exact', before: 0, after: 0 },
                            indent: { firstLine: 640 },
                            children: [wr(lv.head, hf, 32, true), wr(lv.rest, F_BODY, 32, false)]
                        }));
                    }
                }
                else if (isJingLiLine(s)) ch.push(para(s, { indent: { firstLine: 0 } }));
                else if (isSaluteLine(s)) ch.push(para(s, { bold: true, indent: { firstLine: 0 } }));
                else ch.push(para(s, { indent: { firstLine: 640 } }));
            }

            /* 落款：署名与成文日期视为一个整体，右缘距版心右边线空四字（1280缇），以整体中心线对齐；
               用段落「居中 + 左缩进」实现，不引入表格 */
            var psi = personalSignInfo();
            var signLines = [psi ? psi.signText : (state.org || schoolName)];
            if (!psi && state.dept) signLines.push(state.dept);
            signLines.push(dateCN(psi ? psi.date : state.docDate));
            var tw = function (t) {
                return String(t).split('').reduce(function (n, c) {
                    return n + (/[\x00-\xff]/.test(c) ? 160 : 320);
                }, 0);
            };
            var maxW = 0;
            signLines.forEach(function (t) { maxW = Math.max(maxW, tw(t)); });
            var signLeft = Math.max(0, 8844 - 2560 - maxW);
            /* 公章：浮动图片压在落款整体上，水平居中于署名块，垂直居中于落款各行 */
            var sealAsset = psi ? null : (state.sealType === 'blue' ? DA.sealBlue : (state.sealType === 'red' ? DA.sealRed : null));
            var sealRun = null;
            if (sealAsset && sealAsset.b64 && D.ImageRun) {
                try {
                    sealRun = new D.ImageRun({
                        data: b64Bytes(sealAsset.b64),
                        type: 'png',
                        transformation: { width: 128, height: 128 },
                        floating: {
                            horizontalPosition: { relative: 'column', offset: Math.round((signLeft + maxW / 2 + 320) * 635) },
                            verticalPosition: { relative: 'paragraph', offset: Math.round(560 + (signLines.length * 560) / 2 - 960) * 635 },
                            behindDocument: false,
                            allowOverlap: true
                        }
                    });
                } catch (e) { sealRun = null; }
            }
            /* 公章锚定在落款上方的空段落，垂直偏移为正值（WPS 对负偏移兼容性差）；落款各行纯文本加粗 */
            if (sealRun) ch.push(new D.Paragraph({ spacing: { line: LINE, lineRule: 'exact' }, children: [sealRun] }));
            else ch.push(pBlank(560));
            signLines.forEach(function (t) {
                ch.push(para(t, { align: AT.CENTER, indent: { left: signLeft }, bold: true }));
            });

            var fontNum = { ascii: 'Times New Roman', eastAsia: '宋体', hAnsi: 'Times New Roman', cs: 'Times New Roman' };
            var footers;
            if (D.Footer && D.PageNumber && D.PageNumber.CURRENT) {
                footers = { default: new D.Footer({ children: [new D.Paragraph({
                    alignment: AT.CENTER,
                    children: [
                        new D.TextRun({ text: '— ', font: fontNum, size: 28 }),
                        new D.TextRun({ children: [D.PageNumber.CURRENT], font: fontNum, size: 28 }),
                        new D.TextRun({ text: ' —', font: fontNum, size: 28 })
                    ]
                })] }) };
            }
            var doc = new D.Document({
                styles: { default: { document: { run: { font: F_BODY, size: 32 } } } },
                sections: [{
                    properties: { page: {
                        size: { width: 11906, height: 16838 },
                        margin: { top: 2098, bottom: 1984, left: 1588, right: 1474 }
                    } },
                    footers: footers,
                    children: ch
                }]
            });
            /* 文件名＝学年+事项+类型，直接采用通知标题，避免学期前缀重复 */
            var fileName = ((state.docTitle || '通知') + '.docx').replace(/[\\/:*?"<>|]/g, '');
            D.Packer.toBlob(doc).then(function (blob) {
                if (SJ.FileSaver && SJ.FileSaver.save) return SJ.FileSaver.save(blob, fileName);
                var a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = fileName;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
                return true;
            }).then(function (ok) {
                if (ok) SJ.Utils.alert('Word 文档已导出', 'success');
                else SJ.Utils.alert('导出失败，请重试', 'error');
            }).catch(function (e) {
                console.error('[Notice] 导出 Word 失败:', e);
                SJ.Utils.alert('Word 生成失败，请重试', 'danger');
            });
        }

        /* ==================== 导出图片（A4 宽度长图 JPG，高度随内容不裁剪） ==================== */
        function exportImage() {
            var $paper = $('#noticePreview .notice-paper');
            if (!$paper.length) { SJ.Utils.alert('暂无预览内容', 'warning'); return; }
            if (typeof html2canvas === 'undefined') { SJ.Utils.alert('图片组件未加载，请刷新页面后重试', 'danger'); return; }
            var btn = document.getElementById('ndImage');
            var oldHTML = btn ? btn.innerHTML : '';
            if (btn) { btn.disabled = true; btn.innerHTML = '⏳ 生成中…'; }
            var el = $paper[0];
            /* 截图前把纸张钉成 A4 宽度：否则预览面板比 A4 宽时，html2canvas 会按窄宽裁切，右边被切掉 */
            var prevInline = { width: el.style.width, maxWidth: el.style.maxWidth, margin: el.style.margin };
            el.style.width = '794px';
            el.style.maxWidth = '794px';
            el.style.margin = '0';
            function restorePaper() {
                el.style.width = prevInline.width;
                el.style.maxWidth = prevInline.maxWidth;
                el.style.margin = prevInline.margin;
            }
            function restore() { restorePaper(); if (btn) { btn.disabled = false; btn.innerHTML = oldHTML; } }
            function doCapture() {
                var exportWidth = 794;
                var outputWidth = 2480;
                var MAX_CANVAS_HEIGHT = 60000;
                html2canvas(el, {
                    backgroundColor: '#ffffff',
                    scale: outputWidth / exportWidth,
                    useCORS: true,
                    logging: false,
                    width: exportWidth,
                    windowWidth: exportWidth,
                    onclone: function (doc) {
                        var p = doc.querySelector('.notice-paper');
                        /* 逐层解除外层容器的滚动/高度限制，否则超出可视区域的内容会被裁掉 */
                        for (var n = p ? p.parentElement : null; n && n !== doc.body; n = n.parentElement) {
                            var cs = doc.defaultView.getComputedStyle(n);
                            if (cs.overflow !== 'visible') n.style.overflow = 'visible';
                            if (cs.overflowY !== 'visible') n.style.overflowY = 'visible';
                            if (cs.maxHeight !== 'none') n.style.maxHeight = 'none';
                            if (cs.height !== 'auto') n.style.height = 'auto';
                        }
                        doc.documentElement.style.overflow = 'visible';
                        doc.body.style.overflow = 'visible';
                        var left = doc.querySelector('.notice-left');
                        if (left) left.style.display = 'none';
                        /* 导出的图片必须是白纸黑字：去掉预览的深色主题标记 */
                        var pv = doc.querySelector('#noticePreview');
                        if (pv) pv.classList.remove('nd-theme-dark');
                        var right = doc.querySelector('.notice-right');
                        if (right) {
                            right.style.flex = '0 0 auto';
                            right.style.width = exportWidth + 'px';
                            right.style.maxWidth = 'none';
                        }
                        if (p) {
                            p.style.width = exportWidth + 'px';
                            p.style.maxWidth = 'none';
                            p.style.minHeight = '1123px';
                            p.style.height = 'auto';
                            p.style.margin = '0';
                            p.style.boxShadow = 'none';
                        }
                    }
                }).then(function (canvas) {
                    try {
                        /* 宽度固定为 A4（2480px，300 DPI），高度随内容延展，不再分页裁剪 */
                        var outWidth = outputWidth;
                        var outHeight = Math.max(1, Math.round(canvas.height * outWidth / canvas.width));
                        if (outHeight > MAX_CANVAS_HEIGHT) {
                            outWidth = Math.max(1, Math.round(outWidth * MAX_CANVAS_HEIGHT / outHeight));
                            outHeight = MAX_CANVAS_HEIGHT;
                        }
                        var pageCanvas = document.createElement('canvas');
                        pageCanvas.width = outWidth;
                        pageCanvas.height = outHeight;
                        var ctx = pageCanvas.getContext('2d');
                        ctx.fillStyle = '#ffffff';
                        ctx.fillRect(0, 0, outWidth, outHeight);
                        ctx.drawImage(canvas, 0, 0, canvas.width, canvas.height, 0, 0, outWidth, outHeight);
                        var name = (state.docTitle || '通知') + '_' + (state.docDate || todayYmd()) + '.jpg';
                        name = name.replace(/[\\/:*?"<>|\r\n]/g, '_');
                        var a = document.createElement('a');
                        a.href = pageCanvas.toDataURL('image/jpeg', 0.92);
                        a.download = name;
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                        SJ.Utils.alert('A4 长图已导出：' + name, 'success');
                    } catch (e) {
                        console.error('[Notice] 导出图片编码失败:', e);
                        SJ.Utils.alert('图片生成失败：' + (e && e.message ? e.message : e), 'danger');
                    } finally {
                        restore();
                    }
                }, function (e) {
                    console.error('[Notice] 导出图片失败:', e);
                    SJ.Utils.alert('导出图片失败，请重试', 'danger');
                    restore();
                }).catch(function (e) {
                    console.error('[Notice] 导出图片异常:', e);
                    SJ.Utils.alert('图片生成失败：' + (e && e.message ? e.message : e), 'danger');
                    restore();
                });
            }
            /* 等预览里的红头/公章图片加载完再截图，避免图片区域空白 */
            var imgs = el.querySelectorAll('img');
            var pending = 0;
            imgs.forEach(function (img) {
                if (!img.complete) {
                    pending++;
                    var done = function () { pending--; if (pending <= 0) doCapture(); };
                    img.addEventListener('load', done);
                    img.addEventListener('error', done);
                }
            });
            if (pending === 0) doCapture();
        }

        function renderPreview() {
            $('#noticePreview').html('<div class="notice-paper">' + buildDocInner() + '</div>');
        }

        /* ==================== 事件绑定 ==================== */
        $('#noticeCats').on('click', '.notice-cat-btn', function () {
            state.cat = $(this).data('cat');
            state.q = '';
            $('#noticeSearch').val('');
            renderCats();
            renderTplList();
        });
        $('#noticeTpls').on('click', '.notice-tpl-btn', function () {
            selectTpl($(this).data('tpl'));
        });
        $('#noticeSearch').on('input', function () {
            state.q = this.value;
            renderTplList();
            renderCats();
        });

        $('#noticeFields').on('input change', 'input,textarea,select', function (e) {
            if ($(this).is('input[type=checkbox]')) return;
            var key = $(this).data('fkey');
            if (!key) return;
            state.values[key] = $(this).val();
            /* 代课日期变化：清空旧安排，按新课表上下文重建并自动勾选 */
            if (key === 'd1' && e.type === 'change') {
                var tp = currentTpl();
                if (tp && (tp.fields || []).some(function (ff) { return ff.key === 'sub'; })) {
                    state.values.sub = '';
                    renderFields();
                }
            }
            if (!state.manual) regenDoc();
        });
        $('#noticeFields').on('change', '.nd-multi input[type=checkbox]', function () {
            var $box = $(this).closest('.nd-multi');
            var arr = [];
            $box.find('input:checked').each(function () { arr.push(this.value); });
            state.values[$box.data('fkey')] = arr.join(',');
            if (!state.manual) regenDoc();
        });
        /* 「附加考场监考表」勾选：勾选后在正文中按考场自动生成监考表 */
        $('#noticeFields').on('change', '.nd-invig-check', function () {
            var key = $(this).data('fkey');
            state.values[key] = this.checked ? '1' : '';
            if (!state.manual) regenDoc();
        });
        /* 选择年级班级：清空已选学生，学生下拉只显示该班 */
        $('#noticeFields').on('change', 'select[data-fkey="grade"]', function () {
            state.values.grade = $(this).val();
            state.values.student = '';
            state.values.studentId = '';
            state.values.guardian = '';
            state.values.contact = '';
            renderFields();
            if (!state.manual) regenDoc();
        });
        /* 选择学生：记录学籍 ID，重名也能准确区分；家长信息取自监护档案 */
        $('#noticeFields').on('change', 'select[data-fkey="student"]', function () {
            var opt = this.options[this.selectedIndex] || null;
            state.values.student = $(this).val();
            state.values.studentId = opt ? ($(opt).attr('data-id') || '') : '';
            state.values.guardian = opt ? ($(opt).attr('data-guardian') || '') : '';
            state.values.contact = opt ? ($(opt).attr('data-phone') || '') : '';
            renderFields();
            if (!state.manual) regenDoc();
        });
        /* 教师请假条：选人后自动带出名册部门 */
        $('#noticeFields').on('change', 'select[data-fkey="name"]', function () {
            if (currentTpl().id !== 'ban_leave_t') return;
            var name = $(this).val();
            state.values.name = name;
            var t = null;
            getTeachers().forEach(function (x) { if ((x.name || '') === name) t = x; });
            state.values.dept = t ? (t.department || '') : '';
            renderFields();
            if (!state.manual) regenDoc();
        });
        /* 改选原任课教师：清空已选代课教师并重建表单 */
        $('#noticeFields').on('change', 'select[data-fkey="teacher"]', function () {
            state.values.teacher = $(this).val();
            state.values.sub = '';
            renderFields();
            if (!state.manual) regenDoc();
        });
        /* 代课教师：勾选教师后逐人收集第 1—7 节，值格式 张三:3,4;李四:5 */
        $('#noticeFields').on('change', '.nd-sub-list input[type=checkbox]', function () {
            var $box = $(this).closest('.nd-sub-list');
            /* 刚勾选某位代课老师且尚未选节次：按课表自动勾选其「有空代课」的节次（data-autops） */
            if ($(this).hasClass('nd-sub-main') && this.checked) {
                var $row0 = $(this).closest('.nd-sub-row');
                if (!$row0.find('.nd-sub-p:checked').length) {
                    var autoPs = String($row0.data('autops') || '').split(',').filter(Boolean);
                    if (autoPs.length) {
                        $row0.find('.nd-sub-p').each(function () {
                            if (autoPs.indexOf(this.value) >= 0) $(this).prop('checked', true);
                        });
                    }
                }
            }
            var parts = [];
            $box.find('.nd-sub-row').each(function () {
                var $row = $(this);
                var on = $row.find('.nd-sub-main').is(':checked');
                $row.toggleClass('on', on);
                $row.find('.nd-sub-p').prop('disabled', !on);
                if (!on) {
                    $row.find('.nd-sub-p').prop('checked', false);
                    return;
                }
                var ps = [];
                $row.find('.nd-sub-p:checked').each(function () { ps.push(this.value); });
                parts.push($row.data('name') + ':' + ps.join(','));
            });
            state.values[$box.data('fkey')] = parts.join(';');
            if (!state.manual) regenDoc();
        });
        /* 逐节安排表：按节次收集代课教师，值格式 张三:1,2;李四:3 */
        $('#noticeFields').on('change', '.nd-sub-assign', function () {
            var $board = $(this).closest('.nd-sub-board');
            var parts = {}, order = [];
            $board.find('.nd-sub-assign').each(function () {
                var name = this.value;
                var p = String($(this).data('period'));
                if (!name) return;
                if (!parts[name]) { parts[name] = []; order.push(name); }
                parts[name].push(p);
            });
            state.values.sub = order.map(function (n) { return n + ':' + parts[n].join(','); }).join(';');
            /* 同步该节课的学科匹配标签，直观看出能否讲本学科知识点 */
            var $row = $(this).closest('.nd-sub-need-row');
            var $tag = $row.find('.nd-sub-match');
            var lv = $(this).find('option:selected').data('lv');
            if (lv === undefined || lv === null || lv === '') {
                $tag.remove();
            } else {
                if (!$tag.length) $tag = $('<span class="nd-sub-match"></span>').appendTo($row.find('.nd-sub-lesson'));
                $tag.attr('class', 'nd-sub-match lv' + lv).text(subLevelLabel(Number(lv)));
            }
            if (!state.manual) regenDoc();
        });
        /* 代课安排上午/下午/全部切换：仅切换视图，底层 state.values.sub 保留完整安排 */
        $('#noticeFields').on('click', '.nd-sub-periods .btn', function () {
            var v = String($(this).data('speriods') || 'all');
            if (v === state.subPeriods) return;
            state.subPeriods = v;
            if (!state.manual) regenDoc();
            renderFields();
        });

        $('#ndTitle').on('input', function () { state.docTitle = $(this).val(); renderPreview(); });
        $('#ndBody').on('input', function () {
            state.bodyText = $(this).val();
            state.manual = true;
            $('#ndManualBadge').show();
            renderPreview();
        });
        $('#ndRegen').on('click', function () {
            state.manual = false;
            regenDoc();
            SJ.Utils.alert('已按模板重新生成正文', 'success');
        });
        $('#ndOrg').on('input', function () { state.org = $(this).val(); renderPreview(); });
        $('#ndDept').on('input', function () { state.dept = $(this).val(); renderPreview(); });
        $('#ndDate').on('change', function () { state.docDate = $(this).val() || todayYmd(); renderPreview(); });
        $('#ndWenhao').on('input', function () { state.wenhao = $(this).val(); renderPreview(); });
        function refreshHeadSealBtns() {
            var cur = (!state.headType && !state.sealType) ? 'none'
                : (state.sealType ? (state.headType === 'red' ? 'red' : 'blue') : 'seal-none');
            $('#ndStyleGroup .btn').each(function () {
                $(this).toggleClass('active', String($(this).data('style') || '') === cur);
            });
        }
        $('#ndStyleGroup').on('click', '.btn', function () {
            var s = String($(this).data('style') || 'blue');
            if (s === 'red') { state.headType = 'red'; state.sealType = 'red'; }
            else if (s === 'blue') { state.headType = 'blue'; state.sealType = 'blue'; }
            else if (s === 'seal-none') { state.headType = state.headType || 'blue'; state.sealType = ''; }
            else { state.headType = ''; state.sealType = ''; }
            refreshHeadSealBtns();
            renderPreview();
        });

        $('#ndWord').on('click', exportDocx);
        $('#ndImage').on('click', exportImage);

        $('#ndCopy').on('click', function () {
            var lines = [state.docTitle || '通知', ''];
            ndBodyLines(state.bodyText).forEach(function (line) {
                var s = line.trim();
                if (!s) return;
                if (isTableLine(s)) { lines.push(ndTableCells(s).join('　　')); return; }
                if (isSaluteLine(s) || isJingLiLine(s)) { lines.push(s); return; }
                if (/^[一二三四五六七八九十]+、/.test(s)) { lines.push(s); return; }
                lines.push('　　' + s);
            });
            var psc = personalSignInfo();
            lines.push('', '　　　　　　　　　　' + (psc ? psc.signText : (state.org || schoolName)));
            if (!psc && state.dept) lines.push('　　　　　　　　　　' + state.dept);
            lines.push('　　　　　　　　　　' + dateCN(psc ? psc.date : state.docDate));
            var text = lines.join('\n');
            function done() { SJ.Utils.alert('✅ 通知文本已复制到剪贴板', 'success'); }
            function fallbackCopy() {
                var ta = document.createElement('textarea');
                ta.value = text;
                document.body.appendChild(ta);
                ta.select();
                try { document.execCommand('copy'); done(); } catch (e) { SJ.Utils.alert('复制失败，请手动复制', 'error'); }
                document.body.removeChild(ta);
            }
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(); });
            } else { fallbackCopy(); }
        });

        /* ==================== 初始化 ==================== */
        $('#ndOrg').val(state.org);
        $('#ndDate').val(state.docDate);
        refreshHeadSealBtns();
        renderCats();
        selectTpl('kx_open');
    }

    SJ.NoticeModule = { mount: mount, TEMPLATES: TEMPLATES, TPL_CATS: TPL_CATS };
})(window);
