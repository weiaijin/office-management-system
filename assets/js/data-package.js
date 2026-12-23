/**
 * ===================================================================
 * data-package.js  办公室管理系统 ↔ 主系统 数据包
 * ===================================================================
 * 作用：
 *   1) 导出：把本系统全部业务数据打成 sj-dept-package（dept=cwc）JSON，
 *      主系统「系统设置 → 子系统数据导入 → 导入办公室数据包」可直接合并，
 *      字段与记录一一对应；包内数据集名必须是主系统 SJ.KEYS 的标准名
 *      （FEES / MEAL_FEES / FIN_LEDGER…），否则会被主系统财务处白名单过滤掉。
 *   2) 导入：读取本系统数据包（换机迁移）或主系统反向导出的财务处数据包，
 *      按业务键对齐 id 后写入，班级/学生/教师引用自动改写，不产生孤儿数据。
 *   3) 预览：导入前逐数据集列出「包内 / 本机 / 新增 / 更新」，确认后再落库。
 *
 * 包格式（v2，兼容 v1）：
 *   { type:'sj-dept-package', version:2, dept:'cwc', source:'财务处管理系统',
 *     exportedAt, term, counts:{datasets,records,...}, data:{ 数据集名: 数据 } }
 *   data 的键：财务数据集统一用 SJ.KEYS 名（FEES、MEAL_FEES…），
 *   基础数据用 GRADES / TEACHERS / CLASSES / STUDENTS。
 * ===================================================================
 */
(function (global) {
    'use strict';

    var SJ = global.SJ;
    if (!SJ || !SJ.Store || !SJ.KEYS) return;

    var KEYS = SJ.KEYS;
    var Store = SJ.Store;

    var PKG_TYPE = 'sj-dept-package';
    var PKG_VERSION = 2;
    var DEPT = 'office';
    var DEPT_NAME = '办公室';

    /* 不随数据包迁移的键：账号/登录态/外观偏好/当前学期/学校信息/通知/迁移标记
       注意：这里绝不能匹配 sj_fees / sj_meal_fee* / sj_fin_ledger* / sj_payroll 等
       财务业务键，否则导出包里没有财务数据（旧版从政教处复制而来就踩了这个坑）。*/
    var SKIP_RE = /^(sj_login|sj_auth|sj_accounts|sj_admin|sj_remember|sj_auto_backup|sj_schema|sj_current_term|sj_terms|sj_school_info|sj_office_notice|sj_theme_pref|sj_theme_mirror|sj_sidebar_|sj_roster_|sj_disk_restored|sj_layout_ensured_|sj_migrate_|sj_ticker_entered|sj_word_head|sj_manual_term_date|sj_legal_org|sj_sl_carry|sj_data_mtime|sj_import_|sj_blob_db|sj_school_banner_shown|sj_teacher_moral_tab|sj_moral_tab|sj_fee_type_keys_v3|sj_fee_xiaofu_210|sj_meal_cat_keys_v3|sj_[a-z0-9_]*_migrated|sj_[a-z0-9_]*_inited)/i;

    var EXTRA_LABEL = {};
    var EXTRA_ICON = {};

    /* 数据集顺序：先人/班级（依赖），后业务 */
    var DEP_ORDER = ['GRADES', 'SUBJECTS', 'TEACHERS', 'CLASSES', 'STUDENTS'];

    /* 需要做「人员引用」完整性检查的数据集：这些明细带 studentId / teacherId，
       人员被删掉或重新导入（id 变了）之后就会挂空，页面上表现为姓名空白。 */
    var ORPHAN_KEYS = ['FEES', 'MEAL_FEES', 'MEAL_FIN_INCOME', 'MEAL_FIN_EXPENSE', 'FIN_LEDGER', 'TEACHER_ATTENDANCE'];

    var SPEC = [
        { key: 'GRADES', dep: true, label: '年级', icon: 'bi-diagram-3' },
        { key: 'SUBJECTS', label: '学科', icon: 'bi-book' },
        { key: 'TEACHERS', dep: true, label: '教职工', icon: 'bi-person-vcard' },
        { key: 'CLASSES', dep: true, label: '班级', icon: 'bi-people' },
        { key: 'STUDENTS', dep: true, label: '学生', icon: 'bi-person-lines-fill' },

        { key: 'COURSES', label: '教师授课课程', icon: 'bi-journal-bookmark' },
        { key: 'SCHEDULE_HOURS', label: '周课时配置', icon: 'bi-list-ol' },
        { key: 'SCHEDULE_ROUTINE', label: '作息时间', icon: 'bi-clock' },
        { key: 'SCHEDULE_TEMPLATE', label: '周课时模板', icon: 'bi-sliders' },
        { key: 'SCHEDULE_TIMETABLE', label: '课程表排课结果', icon: 'bi-calendar3' },
        { key: 'EXAM_TYPES', label: '考试类型', icon: 'bi-tags' },
        { key: 'EXAM_ROOMS', label: '考场编排', icon: 'bi-door-open' },
        { key: 'INVIGILATION', label: '监考安排', icon: 'bi-clipboard-check' },
        { key: 'GRADING_TASKS', label: '批改安排', icon: 'bi-pencil-square' },
        { key: 'TEACHER_ATTENDANCE', label: '教职工考勤', icon: 'bi-clock-history' },
        { key: 'WEEK_DUTY_V1', label: '值周安排', icon: 'bi-calendar-week' },
        // 监考/批改的配置类明细：主系统反向导出的键名是逻辑名（INVIG_OUTSIDE…），
        // 不登记进 SPEC 会被 acceptKey 判为未知键而丢弃，表现为“配置没跟着过来”。
        { key: 'INVIG_OUTSIDE', label: '场外监考名单', icon: 'bi-person-check' },
        { key: 'INVIG_NOJOIN', label: '不监考名单', icon: 'bi-person-dash' },
        { key: 'GRADING_LEADS', label: '批改学科组长', icon: 'bi-person-badge' },
        { key: 'GRADING_EXCLUDED', label: '不批改学科', icon: 'bi-slash-circle' },
        { key: 'OFFICE_ASSETS_V1', label: '办公室台账（物资）', icon: 'bi-box-seam' },
        { key: 'SCHOOL_DOCS_V1', label: '学校文档', icon: 'bi-folder2-open' },
        { key: 'SCHOOL_DOC_CATS_V1', label: '文档分类', icon: 'bi-folder' }
    ];

    var SPEC_BY = {};
    SPEC.forEach(function (d) { SPEC_BY[d.key] = d; });

    /* ================= 基础工具 ================= */

    function storeOf(name) { return KEYS[name] || name; }
    function asArr(v) { return Array.isArray(v) ? v : []; }
    function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function clone(v) { try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; } }
    function isEmpty(v) {
        if (v === null || v === undefined) return true;
        if (Array.isArray(v)) return v.length === 0;
        if (isObj(v)) return Object.keys(v).length === 0;
        return false;
    }
    function s(v) { return v === null || v === undefined ? '' : String(v).trim(); }
    function msg(e) { return (e && (e.message || e.msg)) || String(e); }
    function fmtNum(n) { return String(n == null ? 0 : n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
    function fmtTerm(t) {
        t = String(t || '');
        return t.replace(/^(\d{4}-\d{4})第/, '$1学年第');
    }
    function fmtTime(iso) {
        if (!iso) return '—';
        try { return new Date(iso).toLocaleString('zh-CN', { hour12: false }); } catch (e) { return String(iso); }
    }
    function esc(v) {
        return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function isTermMap(v) {
        if (!isObj(v)) return false;
        var ks = Object.keys(v);
        if (!ks.length) return false;
        for (var i = 0; i < ks.length; i++) { if (!/^\d{4}-\d{4}/.test(ks[i])) return false; }
        return true;
    }
    function kindOf(v) {
        if (Array.isArray(v)) return 'array';
        if (isObj(v)) return isTermMap(v) ? 'terms' : 'setting';
        return 'value';
    }
    function sizeOf(v) {
        var k = kindOf(v);
        if (k === 'array') return v.length;
        if (k === 'terms') return Object.keys(v).length;
        return isEmpty(v) ? 0 : 1;
    }
    function countOf(v) {
        if (v === null || v === undefined) return 0;
        if (Array.isArray(v)) return v.length;
        if (isObj(v)) {
            var n = 0;
            Object.keys(v).forEach(function (k) { n += countOf(v[k]); });
            return n;
        }
        return 1;
    }
    /* 跨部门共用的数据集名：本系统 SPEC 里没有登记（如办公室没有 FEES），
       断链报告里就会直接显示英文键名，补一层中文兜底。 */
    var COMMON_LABEL = { FEES: '收费', MEAL_FEES: '伙食费', MEAL_FIN_INCOME: '伙食收入', MEAL_FIN_EXPENSE: '伙食支出',
        FIN_LEDGER: '财务台账', FIN_LEDGER_V1: '财务台账', PAYROLL: '工资表', TEACHER_ATTENDANCE: '教职工考勤',
        MORAL_RECORDS: '德育记录', DISCIPLINE_HANDLINGS: '违纪处置', SCORE_RECORDS: '加减分明细',
        DORM_STAY_V1: '住宿床位', WEEKEND_STAY: '周末留校', TEACHER_EVAL_RECORDS: '教师考核',
        teacher_salary_score_records: '教师绩效加减分' };
    function labelOf(k) {
        return (SPEC_BY[k] && SPEC_BY[k].label) || EXTRA_LABEL[k] || COMMON_LABEL[k] || k;
    }
    function iconOf(k) {
        return (SPEC_BY[k] && SPEC_BY[k].icon) || EXTRA_ICON[k] || 'bi-database';
    }
    function slotOf(k) {
        return ({ TEACHERS: 'teacher', CLASSES: 'cls', GRADES: 'grade', STUDENTS: 'stu', SUBJECTS: 'subject',
            TEACHER_EVAL_ITEMS: 'item', CLASS_EVAL_ITEMS: 'citem',
            TEACHER_EVAL_ROUNDS: 'round', DORM_ROOMS: 'room' })[k] || '';
    }
    function allKeys() {
        if (typeof Store.allKeys === 'function') {
            try { return Store.allKeys() || []; } catch (e) { }
        }
        var a = [];
        try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k) a.push(k); } } catch (e2) { }
        return a;
    }
    function acceptExtra(k) {
        if (!k || SKIP_RE.test(k)) return false;
        if (k === 'teacher_salary_score_records') return true;
        return k.indexOf('sj_') === 0;
    }
    function acceptKey(k) {
        if (!k || SKIP_RE.test(k)) return false;
        if (SPEC_BY[k]) return true;
        if (k === 'teacher_salary_score_records') return true;
        return k.indexOf('sj_') === 0;
    }
    function genId(k) {
        try {
            if (SJ.Utils && typeof SJ.Utils.genId === 'function') return SJ.Utils.genId('IMP');
        } catch (e) { }
        return 'IMP_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    }

    /* ================= 业务键 / id 对齐 ================= */

    function reg(k, from, to, m) {
        var slot = slotOf(k);
        if (!slot || from === null || from === undefined) return;
        m[slot][String(from)] = to;
    }

    function gradeNameMap(data) {
        var map = {};
        asArr(Store.getJSON(storeOf('GRADES'))).forEach(function (g) { if (g) map[String(g.id)] = s(g.name); });
        asArr(data && data.GRADES).forEach(function (g) { if (g) map[String(g.id)] = s(g.name); });
        return map;
    }

    function natKey(k, r, gm) {
        if (!r) return '';
        switch (k) {
            case 'GRADES': return 'G|' + s(r.term) + '|' + s(r.name);
            case 'SUBJECTS': return 'SUB|' + s(r.name);
            case 'TEACHERS': {
                var no = r.teacherNo || r.empNo || '';
                /* 工号必须连同姓名一起匹配：各系统各自编号，存在「甲系统的工号 = 乙系统另一个人的工号」，
                   只按工号合并会把两个人并成一个，还会把别人的空字段回填进来。 */
                var tnm = s(r.name).replace(/\s+/g, '');
                return no ? 'T|no:' + s(no) + '|' + tnm : 'T|nm:' + tnm;
            }
            case 'CLASSES': return 'C|' + s(r.term) + '|' + s(r.name) + '|' + ((gm && gm[String(r.gradeId)]) || s(r.gradeId));
            case 'STUDENTS': {
                var sno = r.studentNo || '';
                /* 学号必须连同姓名一起匹配：主系统反向导出与子系统各自编号存在撞号
                   （同一学号在两边对应不同的人），只按学号会错配；撞号时交给下面的
                   「姓名 + 年级 + 班级」兜底去认领本人。 */
                var snm = s(r.name).replace(/\s+/g, '');
                return sno ? 'S|no:' + s(sno) + '|' + snm : 'S|nm:' + snm + '|' + s(r.classId);
            }
            case 'COURSES': return 'CS|' + s(r.term) + '|' + s(r.teacherId) + '|' + s(r.classId) + '|' + s(r.subjectId);
            case 'TEACHER_EVAL_ITEMS': return 'TI|' + s(r.category) + '|' + s(r.name);
            case 'CLASS_EVAL_ITEMS': return 'CI|' + s(r.category) + '|' + s(r.name);
            case 'TEACHER_EVAL_ROUNDS': return 'RD|' + s(r.term) + '|' + s(r.name);
            case 'DORM_ROOMS': return 'RM|' + s(r.term) + '|' + s(r.building) + '|' + s(r.roomNo);
            case 'TEACHER_EVAL_RECORDS': return 'TER|' + s(r.term) + '|' + s(r.roundId) + '|' + s(r.teacherId) + '|' + s(r.week);
            case 'CLASS_EVAL_RECORDS': return 'CER|' + s(r.term) + '|' + s(r.roundId) + '|' + s(r.classId);
            case 'TEACHER_ATTENDANCE': return 'TA|' + s(r.term) + '|' + s(r.month) + '|' + s(r.teacherId);
            /* ---- 财务业务键：同一学生同一学期（同月）视为同一条，重复导入不会翻倍 ---- */
            case 'FEES': return 'F|' + s(r.term) + '|' + s(r.studentId);
            case 'MEAL_FEES': return 'MF|' + s(r.term) + '|' + s(r.month) + '|' + s(r.studentId);
            case 'PAYROLL': return 'PR|' + s(r.term) + '|' + s(r.month) + '|' + s(r.name) + '|' + s(r.empNo);
            case 'MEAL_FIN_INCOME':
                return 'MI|' + s(r.term) + '|' + s(r.month) + '|' + s(r.date) + '|' + s(r.project) + '|' + s(r.amount);
            case 'MEAL_FIN_EXPENSE':
                return 'ME|' + s(r.term) + '|' + s(r.month) + '|' + s(r.date) + '|' + s(r.project) + '|' + s(r.amount);
            case 'FIN_LEDGER':
                return 'FL|' + s(r.term) + '|' + s(r.month) + '|' + s(r.date) + '|' + s(r.kind) + '|' + s(r.project) + '|' + s(r.amount);
            case 'FIN_LEDGER_V1':
                return 'LV|' + s(r.term) + '|' + s(r.category) + '|' + s(r.name) + '|' + s(r.spec || r.unit);
            case 'MORAL_RECORDS': return 'MR|' + s(r.term) + '|' + s(r.month) + '|' + s(r.studentId);
            case 'DORM_STAY_V1': return 'DS|' + s(r.term) + '|' + s(r.studentId) + '|' + s(r.roomNo) + '|' + s(r.bedNo);
            case 'WEEK_DUTY_V1': return 'WD|' + s(r.term) + '|' + s(r.week);
            /* 课表/周课时/作息：同一课位、同一班级同一学科、同一起止时间视为同一条，
               合并导入按业务键对齐，重复导入不翻倍，也不会因本机 id 不同多出一份。 */
            case 'SCHEDULE_TIMETABLE': return 'TT|' + s(r.term) + '|' + s(r.classId) + '|' + s(r.dayIndex) + '|' + s(r.periodIndex);
            case 'SCHEDULE_HOURS': return 'HS|' + s(r.term) + '|' + s(r.classId) + '|' + s(r.subjectId);
            case 'SCHEDULE_ROUTINE': return 'RT|' + s(r.label) + '|' + s(r.start);
            default: return '';
        }
    }

    function buildIndex(list, k, gm) {
        var idx = {};
        asArr(list).forEach(function (r, i) {
            if (!r) return;
            var nk = natKey(k, r, gm);
            if (nk && idx[nk] === undefined) idx[nk] = i;
        });
        return idx;
    }

    function findLocal(list, k, rec, gm, idx) {
        var nk = natKey(k, rec, gm);
        if (nk && idx[nk] !== undefined) return idx[nk];
        if (rec.id !== null && rec.id !== undefined) {
            for (var i = 0; i < list.length; i++) {
                if (list[i] && String(list[i].id) === String(rec.id)) return i;
            }
        }
        return -1;
    }

    /* ===== 同名 + 同班兜底匹配 =====
       学生业务键是「学号」。本机若早先手工录入或从 Excel 导入（学号规则不同、甚至为空），
       与包内同一个人学号对不上，合并导入就判成「另一个人」而新增，人数直接翻倍（275 → 593）。
       这里在学号对不上时再用「姓名 + 班级名」找一次：只有两边都唯一时才认，
       同班确实有多个同名的（真重名）不猜，只报冲突，绝不把两个人并成一个。 */
    function clsNameMap(data) {
        var map = {};
        asArr(Store.getJSON(storeOf('CLASSES'))).forEach(function (c) { if (c) map[String(c.id)] = s(c.name); });
        asArr(data && data.CLASSES).forEach(function (c) { if (c) map[String(c.id)] = s(c.name); });
        return map;
    }
    function fbKey(k, r, cm, gm) {
        if (!r) return '';
        var nm = s(r.name).replace(/\s+/g, '');
        if (!nm) return '';
        /* 班级名在各年级之间会重复（都叫「1班」），必须带年级名，否则同名学生跨年级串在一起，
           候选数一多就永远 match 不上，等于兜底失效。 */
        if (k === 'STUDENTS') return 'N|' + nm + '|' + s((gm && gm[String(r.gradeId)]) || r.gradeId) + '|' + s((cm && cm[String(r.classId)]) || r.classId);
        if (k === 'TEACHERS') return 'N|' + nm;
        return '';
    }
    function fbIndex(list, k, cm, gm) {
        var idx = {};
        asArr(list).forEach(function (r, i) {
            var fk = fbKey(k, r, cm, gm);
            if (!fk) return;
            if (!idx[fk]) idx[fk] = [];
            idx[fk].push(i);
        });
        return idx;
    }

    /* 把包内 id 引用改写成当前系统 id */
    function remapRec(k, r, m) {
        if (!r) return;
        var mapT = function (id) { return m.teacher[String(id)] != null ? m.teacher[String(id)] : id; };
        var mapC = function (id) { return m.cls[String(id)] != null ? m.cls[String(id)] : id; };
        var mapG = function (id) { return m.grade[String(id)] != null ? m.grade[String(id)] : id; };
        /* 学科：按名称对齐后本机可能沿用自己的学科 id，课程表/周课时/授课课程里的 subjectId 必须跟着改写，
           否则换机后单元格找不到学科，表现为课程表有行无科目。 */
        var mapJ = function (id) { return (m.subject && m.subject[String(id)] != null) ? m.subject[String(id)] : id; };
        var mapS = function (id) { return m.stu[String(id)] != null ? m.stu[String(id)] : id; };
        var mapR = function (id) { return m.room[String(id)] != null ? m.room[String(id)] : id; };

        /* id 映射之外再兜一层「学号 / 工号」：名册清空重建、或包内人员没被写进本机时，
           明细仍然能接回同一个人，不会被判成孤儿。 */
        var mapS2 = function (id, no) {
            var v = mapS(id);
            if (v === id && no && m.stuNo && m.stuNo[String(no)] != null) return m.stuNo[String(no)];
            return v;
        };
        var mapT2 = function (id, no) {
            var v = mapT(id);
            if (v === id && no && m.teaNo && m.teaNo[String(no)] != null) return m.teaNo[String(no)];
            return v;
        };

        if (r.teacherId != null) r.teacherId = mapT2(r.teacherId, r.teacherNo);
        if (r.evaluator && m.teacher[String(r.evaluator)] != null) r.evaluator = mapT(r.evaluator);
        if (r.headTeacherId) r.headTeacherId = mapT(r.headTeacherId);
        if (Array.isArray(r.headTeacherIds)) r.headTeacherIds = r.headTeacherIds.map(mapT);
        if (Array.isArray(r.dormHeadIds)) r.dormHeadIds = r.dormHeadIds.map(mapT);
        if (r.classId) r.classId = mapC(r.classId);
        if (r.gradeId) r.gradeId = mapG(r.gradeId);
        if (r.subjectId) r.subjectId = mapJ(r.subjectId);
        if (Array.isArray(r.subjectIds)) r.subjectIds = r.subjectIds.map(mapJ);
        if (r.studentId) r.studentId = mapS2(r.studentId, r.studentNo);
        if (r.roomId) r.roomId = mapR(r.roomId);
        if (r.roundId) {
            var rm = (k === 'CLASS_EVAL_RECORDS') ? m.cround : m.round;
            if (rm && rm[String(r.roundId)] != null) r.roundId = rm[String(r.roundId)];
        }
        /* 加减分明细 / 教师明细：ownerId 按 ownerType 改写 */
        if (r.ownerId) {
            if (s(r.ownerType) === 'teacher') r.ownerId = mapT(r.ownerId);
            else if (s(r.ownerType) === 'student' || !r.ownerType) r.ownerId = mapS(r.ownerId);
        }
        if (r.scores && isObj(r.scores)) {
            var im = (k === 'CLASS_EVAL_RECORDS') ? (m.citem || {}) : (m.item || {});
            var ns = {};
            Object.keys(r.scores).forEach(function (id) { ns[im[id] != null ? im[id] : id] = r.scores[id]; });
            r.scores = ns;
        }
        /* 周末留校：records[].studentId */
        if (Array.isArray(r.records)) {
            r.records.forEach(function (x) { if (x && x.studentId) x.studentId = mapS(x.studentId); });
        }
        /* 住宿异动：refund 记录里的 studentId 已在上面处理 */
        return r;
    }

    /* ================= 采集 / 打包 ================= */

    function collect() {
        var data = {}, rows = [];
        SPEC.forEach(function (d) {
            var v = Store.getJSON(storeOf(d.key));
            if (isEmpty(v)) return;
            data[d.key] = v;
            rows.push({ key: d.key, label: d.label, icon: d.icon, dep: !!d.dep, count: sizeOf(v), kind: kindOf(v) });
        });
        var known = {};
        SPEC.forEach(function (d) { known[storeOf(d.key)] = 1; });
        allKeys().forEach(function (k) {
            if (known[k] || !acceptExtra(k)) return;
            var v = Store.getJSON(k);
            if (isEmpty(v)) return;
            data[k] = v;
            rows.push({ key: k, label: EXTRA_LABEL[k] || k, icon: EXTRA_ICON[k] || 'bi-database', dep: false, count: sizeOf(v), kind: kindOf(v) });
        });
        return { data: attachPeopleNo(data), rows: rows };
    }

    /* 导出时给明细补上「学号 / 姓名」：收费、伙食费、考勤等明细本身只存内部 studentId，
       名册一旦清空重建，内部 id 全变，这些明细就永久挂不上人（页面上只剩空白姓名，
       工作台还会出现「名册在册 0 人 / 已登记收费 924 人」这种自相矛盾的数）。
       补上编号后，不管哪一方换机、清库、重新导入名册，都能按学号把明细接回同一个人。 */
    function attachPeopleNo(data) {
        var stuNo = {}, stuNm = {}, teaNo = {}, teaNm = {};
        var stuList = asArr(data.STUDENTS).length ? asArr(data.STUDENTS) : asArr(Store.getJSON(storeOf('STUDENTS')));
        var teaList = asArr(data.TEACHERS).length ? asArr(data.TEACHERS) : asArr(Store.getJSON(storeOf('TEACHERS')));
        stuList.forEach(function (r) {
            if (!r || r.id == null) return;
            stuNo[String(r.id)] = s(r.studentNo); stuNm[String(r.id)] = s(r.name);
        });
        teaList.forEach(function (r) {
            if (!r || r.id == null) return;
            teaNo[String(r.id)] = s(r.teacherNo); teaNm[String(r.id)] = s(r.name);
        });
        function fill(rec) {
            if (!rec) return rec;
            var o = null;
            if (rec.studentId != null) {
                var sid = String(rec.studentId);
                if (!s(rec.studentNo) && stuNo[sid]) { o = o || clone(rec); o.studentNo = stuNo[sid]; }
                if (!s(rec.studentName) && stuNm[sid]) { o = o || clone(rec); o.studentName = stuNm[sid]; }
            }
            if (rec.teacherId != null) {
                var tid = String(rec.teacherId);
                if (!s(rec.teacherNo) && teaNo[tid]) { o = o || clone(rec); o.teacherNo = teaNo[tid]; }
                if (!s(rec.teacherName) && teaNm[tid]) { o = o || clone(rec); o.teacherName = teaNm[tid]; }
            }
            return o || rec;
        }
        ORPHAN_KEYS.forEach(function (k) {
            var v = data[k];
            if (Array.isArray(v)) data[k] = v.map(fill);
            else if (isObj(v)) {
                Object.keys(v).forEach(function (t) {
                    if (Array.isArray(v[t])) v[t] = v[t].map(fill);
                });
            }
        });
        return data;
    }

    function statsOf(data) {
        var n = function (k) { return countOf(data[k]); };
        return {
            students: n('STUDENTS'),
            teachers: n('TEACHERS'),
            classes: n('CLASSES'),
            courses: n('COURSES'),
            timetable: n('SCHEDULE_TIMETABLE'),
            invigilation: n('INVIGILATION'),
            grading: n('GRADING_TASKS'),
            attendance: n('TEACHER_ATTENDANCE'),
            assets: n('OFFICE_ASSETS_V1'),
            docs: n('SCHOOL_DOCS_V1')
        };
    }

    function buildPackage() {
        var c = collect();
        var total = 0;
        c.rows.forEach(function (r) { total += r.count; });
        return {
            type: PKG_TYPE,
            version: PKG_VERSION,
            dept: DEPT,
            app: '办公室管理系统',
            source: '办公室管理系统',
            exportedAt: new Date().toISOString(),
            // 学期统一输出全名（2026-2027学年第一学期），与主系统口径一致，
            // 否则导入方按“学期|名称”对齐年级会错位、多出一整套年级。
            term: (function () {
                var t = (SJ.Utils && SJ.Utils.getCurrentTerm) ? SJ.Utils.getCurrentTerm() : '';
                try { if (SJ.Utils && SJ.Utils.normalizeTerm) t = SJ.Utils.normalizeTerm(t); } catch (e) { }
                return t;
            })(),
            counts: { datasets: c.rows.length, records: total, stats: statsOf(c.data) },
            data: c.data
        };
    }

    function pkgData(pkg) {
        if (!pkg) return {};
        if (isObj(pkg.data)) return pkg.data;
        /* 兼容裸数据集导出 */
        var out = {};
        Object.keys(pkg).forEach(function (k) {
            if (['type', 'version', 'source', 'exportedAt', 'term', 'counts', 'dept', 'app'].indexOf(k) >= 0) return;
            out[k] = pkg[k];
        });
        return out;
    }

    function pkgDept(pkg) {
        if (!pkg) return '';
        if (pkg.dept) return String(pkg.dept);
        var src = String(pkg.source || '');
        if (src.indexOf('政教') >= 0) return 'zjc';
        if (src.indexOf('财务') >= 0) return 'cwc';
        var dn = { '办公室': 'office', '教务处': 'jwc', '财务处': 'cwc', '总务处': 'zwc', '校超市': 'cs', '实时教学': 'sj' };
        for (var k in dn) { if (src.indexOf(k) >= 0) return dn[k]; }
        return '';
    }

    var DEPT_NAMES = { office: '办公室', jwc: '教务处', cwc: '财务处', zjc: '政教处', zwc: '总务处', cs: '校超市', sj: '实时教学运行' };

    /* 严格校验数据包归属：只接受本系统的数据包（或主系统按本部门白名单反向导出的包）。
       其它部门的数据包一律拒绝，一个字段都不写——各系统存在同名存储键
       （sj_students / sj_teachers / sj_fees / sj_teacher_attendance …），
       含义并不相同，混导会把别部门的数据写进本系统，造成数据错乱。 */
    function blockReason(pkg) {
        if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) return '文件内容不是有效的数据包。';
        if (pkg.type && pkg.type !== PKG_TYPE) return '这不是本系统的数据包文件，已拒绝导入。';
        var d = pkgDept(pkg);
        if (d) {
            if (d !== DEPT) {
                var dn = DEPT_NAMES[d] || d;
                return '这是「' + dn + '」的数据包，不能导入' + DEPT_NAME + '管理系统。请到「' + dn +
                    '管理系统」中导入；各子系统的数据包互不通用。';
            }
            return '';
        }
        /* 没有 dept / source 标记的旧包：只有包内数据集全部属于本系统才放行 */
        var data = pkgData(pkg);
        var foreign = Object.keys(data).filter(function (k) { return !acceptKey(k) && !isEmpty(data[k]); });
        if (foreign.length) {
            return '这个数据包来源不明，且含有' + DEPT_NAME + '管理系统不使用的数据集（' + foreign.slice(0, 3).join('、') +
                (foreign.length > 3 ? ' 等' : '') + '），已拒绝导入。请使用本系统导出的数据包。';
        }
        return '';
    }

    /* ================= 导入预览 ================= */

    function analyze(pkg) {
        var data = pkgData(pkg);
        /* [v49] 预览口径与落库一致：先按人的固有身份净化（副本），
           否则预览说「新增 53 条」，实际导入只落 27 条，用户无法判断。 */
        try {
            if (SJ.Identity && SJ.Identity.sanitizeData) {
                data = clone(data);
                var _an = SJ.Identity.sanitizeData(data);
                if (_an.teachers || _an.students || _an.courses || _an.byId) {
                    try { console.info('[data-package] 预览净化：合并教职工 ' + _an.teachers +
                        ' 条、学生 ' + _an.students + ' 条，清理重复课程 ' + _an.courses + ' 条'); } catch (e) {}
                }
            }
        } catch (eAn) { try { console.warn('[data-package] 预览净化失败', eAn); } catch (e) {} }
        var gm = gradeNameMap(data);
        var cm = clsNameMap(data);
        var rows = [], total = 0, recognized = 0;
        var keys = [];
        SPEC.forEach(function (d) { if (data[d.key] !== undefined && !isEmpty(data[d.key])) keys.push(d.key); });
        Object.keys(data).forEach(function (k) {
            if (keys.indexOf(k) >= 0) return;
            if (!acceptKey(k) || isEmpty(data[k])) return;
            keys.push(k);
        });
        keys.forEach(function (k) {
            var v = data[k];
            var spec = SPEC_BY[k];
            var local = Store.getJSON(storeOf(k));
            var row = {
                key: k, label: labelOf(k), icon: iconOf(k), dep: !!(spec && spec.dep),
                inCount: sizeOf(v), localCount: sizeOf(local), add: 0, upd: 0,
                hasLocal: !isEmpty(local), kind: kindOf(v)
            };
            if (Array.isArray(v)) {
                var curL = asArr(local);
                var idx = buildIndex(curL, k, gm);
                var fbi = fbIndex(curL, k, cm, gm);
                var claimed = {};
                v.forEach(function (r) {
                    if (!r) return;
                    if (findLocal(curL, k, r, gm, idx) >= 0) { row.upd++; return; }
                    var fk = fbKey(k, r, cm, gm);
                    var cand = fk ? (fbi[fk] || []) : [];
                    if (cand.length === 1 && !claimed[cand[0]]) {
                        claimed[cand[0]] = 1;
                        row.nmMerge = (row.nmMerge || 0) + 1;
                        return;
                    }
                    if (cand.length > 1) row.nmAmbig = (row.nmAmbig || 0) + 1;
                    row.add++;
                });
                row.finalCount = row.localCount + row.add;
            } else if (isObj(v)) {

                var terms = Object.keys(v);
                row.terms = terms.length;
                row.termNames = terms.slice(0, 3).join('、') + (terms.length > 3 ? ' 等' : '');
                row.upd = row.inCount;
            }
            total += row.inCount;
            recognized++;
            rows.push(row);
        });
        return {
            rows: rows, total: total, recognized: recognized,
            dept: pkgDept(pkg),
            source: pkg.source || pkg.app || '未知来源',
            exportedAt: pkg.exportedAt || '',
            term: pkg.term || '',
            version: pkg.version || 1
        };
    }

    /* ================= 导入落库 ================= */

    function fillEmpty(dst, src) {
        var changed = false;
        Object.keys(src).forEach(function (f) {
            if (f === 'id') return;
            var cur = dst[f];
            if (cur === undefined || cur === null || cur === '') { dst[f] = src[f]; changed = true; }
        });
        return changed;
    }

    /* 覆盖模式下的字段覆盖：包内有值就以包内为准，包内为空则保留本机值。
       用途：换电脑迁移时让「住校 / 走读 / 退学 / 班级 / 备注」等状态跟包内一致，
       又不至于把本机独有的照片、联系方式、地址清空。 */
    function overwriteFields(dst, src) {
        var changed = false;
        Object.keys(src).forEach(function (f) {
            if (f === 'id') return;
            var v = src[f];
            if (v === undefined || v === null || v === '') return;
            var same = (typeof v === 'object')
                ? (JSON.stringify(dst[f]) === JSON.stringify(v))
                : (String(dst[f] === undefined || dst[f] === null ? '' : dst[f]) === String(v));
            if (!same) { dst[f] = v; changed = true; }
        });
        return changed;
    }

    function mergeById(local, incoming) {
        var cur = asArr(local).slice(0), idx = {};
        cur.forEach(function (r, i) { if (r && r.id != null) idx[String(r.id)] = i; });
        incoming.forEach(function (r) {
            if (!r) return;
            var i = r.id != null && idx[String(r.id)] !== undefined ? idx[String(r.id)] : -1;
            if (i >= 0) cur[i] = r;
            else { cur.push(r); if (r.id != null) idx[String(r.id)] = cur.length - 1; }
        });
        return cur;
    }

    function mergeObject(base, incoming) {
        var out = clone(base) || {};
        Object.keys(incoming).forEach(function (t) {
            var a = out[t], b = incoming[t];
            if (Array.isArray(a) && Array.isArray(b)) out[t] = mergeById(a, b);
            else if (isObj(a) && isObj(b)) out[t] = mergeObject(a, b);
            else out[t] = b;
        });
        return out;
    }

    /* ===== 学期范围（可选）：只导一个学期 =====
       数据包是整库快照，全量合并会把主系统里的历史/未来学期骨架（空年级、空班级）一起带进本机。
       规则分三层，核心约束是「不能把明细的引用切掉」：
         ① 跨学期共用档案（学生/教师/学科/考核维度）不过滤——学生记录被切掉，
            成绩、考勤、收费、床位里的 studentId 立刻变死链；
         ② 其余数组记录，凡带 term 且不等于目标学期即丢弃；无 term 或 term 为空保留（无从判断）；
         ③ 以学期为键的对象（收费标准等）只留目标学期的那个键，多留会让同一份标准存两版。
       目标学期取「数据包所属学期」，不是本机当前学期：导入上学期包时按当前学期切会切成空包。 */
    function filterByTerm(pkg, termOnly) {
        var data = pkgData(pkg);
        var out = { pkg: pkg, dropped: 0, term: '' };
        if (!termOnly) return out;
        var NT = function (t) {
            try { return (SJ.Utils && SJ.Utils.normalizeTerm) ? SJ.Utils.normalizeTerm(t) : String(t == null ? '' : t); }
            catch (e) { return String(t == null ? '' : t); }
        };
        var target = NT(pkg && pkg.term);
        if (!target) return out;
        var ARCHIVE = { TEACHERS: 1, STUDENTS: 1, SUBJECTS: 1, EXAM_TYPES: 1, POSITIONS: 1,
            TEACHER_EVAL_ITEMS: 1, CLASS_EVAL_ITEMS: 1, MEAL_FEE_CATS: 1 };
        /* 深拷贝，勾选来回切换时不污染原始数据包 */
        var copy = { term: pkg.term, source: pkg.source, app: pkg.app, dept: pkg.dept,
            version: pkg.version, exportedAt: pkg.exportedAt, data: {} };
        Object.keys(data).forEach(function (k) {
            var v = data[k];
            /* 本系统根本不接收的数据集原样透传、不计入跳过条数，否则「其它学期 N 条」会虚高 */
            if (!ARCHIVE[k] && typeof acceptKey === 'function' && !acceptKey(k)) { copy.data[k] = clone(v); return; }
            if (Array.isArray(v)) {
                if (ARCHIVE[k]) { copy.data[k] = clone(v); return; }
                var kept = [];
                v.forEach(function (r) {
                    if (!r || typeof r !== 'object' || !('term' in r)) { kept.push(clone(r)); return; }
                    var t = NT(r.term);
                    if (!t || t === target) kept.push(clone(r));
                    else out.dropped++;
                });
                if (kept.length) copy.data[k] = kept;
            } else if (isObj(v)) {
                var nv = {}, hitTermKey = false;
                Object.keys(v).forEach(function (kk) {
                    if (/学年|学期|^\d{4}\s*-\s*\d{4}/.test(kk)) {
                        hitTermKey = true;
                        if (NT(kk) !== target) { out.dropped++; return; }
                    }
                    nv[kk] = clone(v[kk]);
                });
                if (Object.keys(nv).length) copy.data[k] = nv;
            } else if (v !== undefined && v !== null) {
                copy.data[k] = clone(v);
            }
        });
        out.pkg = copy;
        out.term = target;
        return out;
    }

    function applyPackage(pkg, mode, opts) {
        /* 归属兜底：不是本系统的数据包，任何入口都不得写入本机数据 */
        var _blocked = blockReason(pkg);
        if (_blocked) {
            return { added: 0, updated: 0, same: 0, keys: 0, failed: [_blocked], blocked: true,
                dangling: 0, nameMatched: 0, nameAmbig: 0, reNo: 0, dropped: 0, term: '',
                cleanTeachers: 0, cleanStudents: 0, cleanCourses: 0, cleanById: 0, cleanRefs: 0, stuCount: 0, teaCount: 0 };
        }
        var scoped = filterByTerm(pkg, !!(opts && opts.termOnly));
        pkg = scoped.pkg;

        var data = pkgData(pkg);
        /* [v49] 导入前本机自愈：把已存在的重复名册先收敛，
           否则「本机 53 条 + 包内 27 条」仍会留下 26 条多余记录。 */
        var _localClean = null;
        try {
            if (SJ.Identity && SJ.Identity.sanitizeLocal) {
                _localClean = SJ.Identity.sanitizeLocal();
            }
        } catch (eLc) { try { console.warn('[data-package] 本机自愈失败', eLc); } catch (e) {} }
        /* 学期名对齐到本系统口径（本系统一律短名「2026-2027第一学期」）：
           主系统反向导出的是全名「2026-2027学年第一学期」，不换算就会按「学期|名称」
           对齐失败，导入一次多出一整套年级/班级，页面按学期过滤还会重复显示。 */
        (function alignTerms() {
            var NT = function (t) {
                try { return (SJ.Utils && SJ.Utils.normalizeTerm) ? SJ.Utils.normalizeTerm(t) : t; } catch (e) { return t; }
            };
            Object.keys(data).forEach(function (k) {
                var v = data[k];
                if (Array.isArray(v)) {
                    v.forEach(function (r) {
                        if (!r || typeof r !== 'object' || !('term' in r)) return;
                        var oldT = String(r.term == null ? '' : r.term);
                        var newT = NT(oldT);
                        r.term = newT;
                        // 名称里嵌了学期的（考核轮次、值周周次等）跟着换，否则业务键对不上会多出一条
                        if (newT && oldT && newT !== oldT) {
                            Object.keys(r).forEach(function (f) {
                                if (f === 'term') return;
                                var sv = r[f];
                                if (typeof sv === 'string' && sv.indexOf(oldT) >= 0) r[f] = sv.split(oldT).join(newT);
                            });
                        }
                    });
                } else if (isObj(v)) {
                    var nv = {}, hit = false;
                    Object.keys(v).forEach(function (kk) { var nk = NT(kk); if (nk !== kk) hit = true; nv[nk] = v[kk]; });
                    if (hit) data[k] = nv;
                }
            });
        })();
        /* [v49] 包内智能净化：同一人换了工号/id/职务写法也认得出来，
           合并后把全部明细引用改写到保留记录，课程按业务键去重。 */
        var _pkgClean = null;
        try {
            if (SJ.Identity && SJ.Identity.sanitizeData) {
                _pkgClean = SJ.Identity.sanitizeData(data);
                if (_pkgClean.teachers || _pkgClean.students || _pkgClean.courses || _pkgClean.byId) {
                    try { console.info('[data-package] 导入净化：合并教职工 ' + _pkgClean.teachers +
                        ' 条、学生 ' + _pkgClean.students + ' 条，清理重复课程 ' + _pkgClean.courses +
                        ' 条、重复档案 ' + _pkgClean.byId + ' 条'); } catch (e) {}
                }
            }
        } catch (ePc) { try { console.warn('[data-package] 导入净化失败', ePc); } catch (e) {} }
        var overwrite = mode === 'overwrite';
        var res = { added: 0, updated: 0, same: 0, keys: 0, failed: [], dangling: 0,
            nameMatched: 0, nameAmbig: 0, reNo: 0,
            dropped: scoped.dropped, term: scoped.term };
        /* [v49] 把系统自动做的去重写进结果，让用户看得见、可核对 */
        var _c = _pkgClean || {}, _lc = _localClean || {};
        res.cleanTeachers = (_c.teachers || 0) + (_lc.teachers || 0);
        res.cleanStudents = (_c.students || 0) + (_lc.students || 0);
        res.cleanCourses = (_c.courses || 0) + (_lc.courses || 0);
        res.cleanById = (_c.byId || 0) + (_lc.byId || 0);
        res.cleanRefs = (_c.refs || 0) + (_lc.refs || 0);
        var map = { teacher: {}, cls: {}, grade: {}, stu: {}, subject: {}, item: {}, citem: {}, round: {}, room: {}, stuNo: {}, teaNo: {} };
        var gm = gradeNameMap(data);
        var cm = clsNameMap(data);

        /* 明细自带「学号 / 工号」→ 本机人员的索引。名册被清空重建后内部 id 全变，
           只靠 id 映射接不回来；有学号就能把收费、伙食费、考勤明细重新接到同一个人身上。 */
        (function buildNoIndex() {
            asArr(Store.getJSON(storeOf('STUDENTS'))).forEach(function (r) {
                var no = s(r && r.studentNo);
                if (no && map.stuNo[no] == null) map.stuNo[no] = r.id;
            });
            asArr(Store.getJSON(storeOf('TEACHERS'))).forEach(function (r) {
                var no = s(r && r.teacherNo);
                if (no && map.teaNo[no] == null) map.teaNo[no] = r.id;
            });
        })();

        /* 1) 依赖数据：只补空字段，永远不覆盖本机已有内容 */
        DEP_ORDER.forEach(function (k) {
            var inc = data[k];
            if (!Array.isArray(inc) || !inc.length) return;
            try {
                var store = storeOf(k);
                var local = Store.getJSON(store);
                var cur = asArr(local);
                var idx = buildIndex(cur, k, gm);
                var fbi = fbIndex(cur, k, cm, gm);
                var claimed = {};
                inc.forEach(function (r) {
                    if (!r) return;
                    remapRec(k, r, map);
                    var i = findLocal(cur, k, r, gm, idx);
                    if (i < 0) {
                        /* 学号对不上：按「姓名 + 班级」兜底，两边都唯一才认 */
                        var fk = fbKey(k, r, cm, gm);
                        var cand = fk ? (fbi[fk] || []) : [];
                        var pick = -1;
                        for (var ci = 0; ci < cand.length; ci++) {
                            if (!claimed[cand[ci]]) { pick = cand[ci]; break; }
                        }
                        if (pick >= 0 && cand.length === 1) {
                            i = pick;
                            res.nameMatched++;
                            /* 采纳包内学号/工号：下次导入就能按编号对齐，不再反复走兜底 */
                            var noF = (k === 'STUDENTS') ? 'studentNo' : 'teacherNo';
                            var noV = r[noF];
                            if (noV && String(cur[i][noF] || '') !== String(noV)) {
                                cur[i][noF] = noV;
                                res.reNo++;
                            }
                        } else if (cand.length > 1) {
                            res.nameAmbig++;
                        }
                    }
                    if (i >= 0) {
                        claimed[i] = 1;
                        reg(k, r.id, cur[i].id, map);
                        if ((overwrite ? overwriteFields : fillEmpty)(cur[i], r)) res.updated++; else res.same++;
                    } else {
                        var nr = clone(r);
                        if (nr.id === null || nr.id === undefined) nr.id = genId(k);
                        cur.push(nr);
                        reg(k, r.id, nr.id, map);
                        var nk = natKey(k, nr, gm);
                        if (nk) idx[nk] = cur.length - 1;
                        res.added++;
                    }
                });
                /* 落库前按 id 兜底去重：导入是按业务键（工号/学期+年级+班名）合并的，
                   数据包内若把同一条记录重复追加两遍（id 相同），合并时都命中同一条本机记录，
                   但 cur 数组里的多余副本不会被删除，班级/教师就会成倍出现。
                   这里统一去掉 id 相同的多余副本，保证任何来源的数据包都不会制造重复。 */
                var _idSeen = Object.create(null), _idKept = [], _idDropped = 0;
                cur.forEach(function (_r) {
                    if (_r && _r.id != null) {
                        var _ik = 'id:' + _r.id;
                        if (_idSeen[_ik]) { _idDropped++; return; }
                        _idSeen[_ik] = 1;
                    }
                    _idKept.push(_r);
                });
                if (_idDropped) {
                    cur = _idKept;
                    try { console.info('[data-package] ' + k + ' 去除重复记录', _idDropped, '条'); } catch (e) {}
                }
                Store.setJSON(store, cur);
                res.keys++;
            } catch (e) { res.failed.push(labelOf(k) + '（' + msg(e) + '）'); }
        });

        /* 2) 业务数据 */
        Object.keys(data).forEach(function (k) {
            if (DEP_ORDER.indexOf(k) >= 0) return;
            if (!acceptKey(k)) return;
            var inc = data[k];
            if (isEmpty(inc)) return;
            try {
                var store = storeOf(k);
                if (Array.isArray(inc)) {
                    var list = overwrite ? [] : asArr(Store.getJSON(store));
                    /* 纯字符串数组（文档分类等）没有 id，按值去重合并；
                       原来会走下面的按 id 分支，报「Cannot create property 'id' on string」。 */
                    if (inc.length && typeof inc[0] === 'string') {
                        var seenS = {};
                        list.forEach(function (x) { seenS[String(x)] = 1; });
                        var addS = 0;
                        inc.forEach(function (x) {
                            var sv = String(x == null ? '' : x);
                            if (!sv || seenS[sv]) return;
                            seenS[sv] = 1; list.push(x); addS++;
                        });
                        if (addS) res.added += addS; else res.same += inc.length;
                        Store.setJSON(store, list);
                        res.keys++;
                        return;
                    }
                    var idx2 = buildIndex(list, k, gm);
                    inc.forEach(function (r) {
                        if (!r) return;
                        remapRec(k, r, map);
                        var i = overwrite ? -1 : findLocal(list, k, r, gm, idx2);
                        if (i >= 0) {
                            r.id = list[i].id;
                            if (JSON.stringify(list[i]) === JSON.stringify(r)) res.same++;
                            else { list[i] = r; res.updated++; }
                        } else {
                            var nr = clone(r);
                            if (nr.id === null || nr.id === undefined) nr.id = genId(k);
                            list.push(nr);
                            var nk = natKey(k, nr, gm);
                            if (nk) idx2[nk] = list.length - 1;
                            res.added++;
                        }
                    });
                    Store.setJSON(store, list);
                } else if (isObj(inc)) {
                    /* 学期嵌套表（台账等）：逐学期按 id 合并；覆盖模式整键替换 */
                    Object.keys(inc).forEach(function (t) {
                        var arr = inc[t];
                        if (Array.isArray(arr)) arr.forEach(function (r) { if (r) remapRec(k, r, map); });
                    });
                    var localObj = Store.getJSON(store);
                    var out = overwrite ? clone(inc) : mergeObject(isObj(localObj) ? localObj : {}, inc);
                    if (!overwrite && JSON.stringify(out) === JSON.stringify(localObj)) res.same += countOf(inc);
                    else res.updated += countOf(inc);
                    Store.setJSON(store, out);
                } else {
                    Store.setJSON(store, inc);
                    res.updated++;
                }
                res.keys++;
            } catch (e2) { res.failed.push(labelOf(k) + '（' + msg(e2) + '）'); }
        });

        /* 3) 引用完整性检查：找不到对应学生 / 教职工的明细条数。
           逐数据集分开统计——只说「N 条未匹配」看不出是收费还是伙食费，也判断不了该不该清。 */
        try {
            var stuIds = {}, teaIds = {};
            asArr(Store.getJSON(storeOf('STUDENTS'))).forEach(function (x) { if (x && x.id != null) stuIds[String(x.id)] = 1; });
            asArr(Store.getJSON(storeOf('TEACHERS'))).forEach(function (x) { if (x && x.id != null) teaIds[String(x.id)] = 1; });
            res.stuCount = Object.keys(stuIds).length;
            res.teaCount = Object.keys(teaIds).length;
            var by = {};
            ORPHAN_KEYS.forEach(function (k) {
                var v = Store.getJSON(storeOf(k));
                if (!Array.isArray(v)) return;
                var bad = 0;
                v.forEach(function (r) {
                    if (!r) return;
                    var id = (k === 'TEACHER_ATTENDANCE') ? r.teacherId : r.studentId;
                    if (!id) return;
                    var ok = (k === 'TEACHER_ATTENDANCE') ? teaIds[String(id)] : stuIds[String(id)];
                    if (!ok) bad++;
                });
                if (bad) { by[k] = bad; res.dangling += bad; }
            });
            res.danglingBy = by;
        } catch (e4) { }

        return res;
    }

    /* ================= 保存文件 ================= */

    function fileName(prefix) {
        var d = new Date();
        var stamp = d.getFullYear() + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2);
        return '办公室管理系统_' + prefix + '_' + stamp + '.json';
    }

    function saveText(text, name, cb) {
        var B = global.NativeBridge;
        /* 桌面版：直接写入数据中心\当前学期\数据包，不弹任何另存为窗口 */
        if (B && typeof B.savePackage === 'function') {
            try {
                var bufP = new TextEncoder().encode(text);
                B.savePackage(name, bufP.buffer).then(function (r) {
                    if (r && r.ok && r.path) cb({ ok: true, name: name, path: r.path });
                    else cb({ ok: false, msg: (r && r.msg) || '写入文件失败' });
                }).catch(function (e) {
                    try {
                        var blob0 = new Blob([text], { type: 'application/json' });
                        var a0 = document.createElement('a');
                        a0.href = URL.createObjectURL(blob0);
                        a0.download = name;
                        document.body.appendChild(a0); a0.click();
                        setTimeout(function () { URL.revokeObjectURL(a0.href); a0.remove(); }, 1500);
                        cb({ ok: true, name: name });
                    } catch (e3) { cb({ ok: false, msg: msg(e3) }); }
                });
                return;
            } catch (e) { /* 落到下面的旧通道 */ }
        }
        // 桌面版：默认存到 数据中心\当前学期\数据包\，对话框里可改到 U 盘 / 桌面，
        // 保存后拿到真实路径，交给「导出完成」弹窗显示位置并可一键打开文件夹。
        if (B && typeof B.saveFileAs === 'function') {
            try {
                var buf0 = new TextEncoder().encode(text);
                B.saveFileAs(name, buf0.buffer, '数据包').then(function (r) {
                    if (r && r.ok && r.path) cb({ ok: true, name: name, path: r.path });
                    else if (r && r.canceled) cb({ ok: false, canceled: true });
                    else cb({ ok: false, msg: (r && r.msg) || '写入文件失败' });
                }).catch(function (e) { cb({ ok: false, msg: msg(e) }); });
                return;
            } catch (e) { /* 落到下面的旧通道 */ }
        }
        if (B && typeof B.saveFile === 'function') {
            try {
                var buf = new TextEncoder().encode(text);
                B.saveFile(name, buf.buffer).then(function (ok) {
                    cb(ok ? { ok: true, name: name } : { ok: false, canceled: true });
                }).catch(function (e) { cb({ ok: false, msg: msg(e) }); });
                return;
            } catch (e) { /* 落到浏览器下载 */ }
        }
        try {
            var blob = new Blob([text], { type: 'application/json' });
            var a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = name;
            document.body.appendChild(a); a.click();
            setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
            cb({ ok: true, name: name });
        } catch (e2) { cb({ ok: false, msg: msg(e2) }); }
    }

    /* 清理孤儿明细：删掉引用了「本机不存在的人员」的记录。
       只处理带 studentId / teacherId 且该 id 在名册里找不到的记录；
       名册为空时直接拒绝——那说明名册还没导入，此时清会把正常数据当孤儿删掉。 */
    /* 明细里有没有钱：换电脑 / 重新导入后人员 id 会变，这类记录绝不能因为「挂不上人」被删掉。 */
    function recHasMoney(r) {
        if (!r || typeof r !== 'object') return false;
        var it = r.items;
        if (it && typeof it === 'object') {
            var keys = Object.keys(it);
            for (var i = 0; i < keys.length; i++) {
                var c = it[keys[i]] || {};
                if ((Number(c.paid) || 0) > 0 || (Number(c.amount) || 0) > 0) return true;
            }
        }
        var nums = ['amount', 'paid', 'paidAmount', 'netPay', 'total', 'money', 'fee', 'salary', 'sum'];
        for (var j = 0; j < nums.length; j++) { if ((Number(r[nums[j]]) || 0) > 0) return true; }
        return false;
    }

    function cleanOrphans() {
        var stuIds = {}, teaIds = {};
        asArr(Store.getJSON(storeOf('STUDENTS'))).forEach(function (x) { if (x && x.id != null) stuIds[String(x.id)] = 1; });
        asArr(Store.getJSON(storeOf('TEACHERS'))).forEach(function (x) { if (x && x.id != null) teaIds[String(x.id)] = 1; });
        if (!Object.keys(stuIds).length && !Object.keys(teaIds).length) {
            return { ok: false, msg: '名册为空，请先导入学生 / 教职工名册再清理。' };
        }
        var out = { ok: true, removed: 0, by: {} };
        ORPHAN_KEYS.forEach(function (k) {
            var v = Store.getJSON(storeOf(k));
            if (!Array.isArray(v) || !v.length) return;
            var kept = [], rm = 0;
            v.forEach(function (r) {
                if (!r) return;
                var id = (k === 'TEACHER_ATTENDANCE') ? r.teacherId : r.studentId;
                if (!id) { kept.push(r); return; }
                var ok = (k === 'TEACHER_ATTENDANCE') ? teaIds[String(id)] : stuIds[String(id)];
                /* 有金额 / 有实收的一律保留：人员 id 对不上时也不能把钱删掉，界面最多显示空白姓名。 */
                if (ok || recHasMoney(r)) kept.push(r); else rm++;
            });
            if (rm) { Store.setJSON(storeOf(k), kept); out.by[k] = rm; out.removed += rm; }
        });
        return out;
    }

    /* ================= 界面 ================= */

    var CSS_ID = 'dpCss';

    function ensureCss() {
        if (document.getElementById(CSS_ID)) return;
        var css = [
            '#acctMask .acct-box{background:var(--ds-bg-elev-2,#f7f8fa);color:var(--ds-text,#1f1f1f);}',
            '#acctMask .acct-group{background:var(--ds-bg-elev-1,#fff);border-color:var(--ds-line,#eef0f3);}',
            '#acctMask .acct-item{background:var(--ds-bg-elev-1,#fff);border-bottom-color:var(--ds-line,#f2f3f5);}',
            '#acctMask .acct-item:hover{background:var(--ds-bg-hover,#f8fafc);}',
            '#acctMask .acct-item-name{color:var(--ds-text,#1f1f1f);}',
            '#acctMask .acct-item-desc,#acctMask .acct-group-title{color:var(--ds-text-3,#8c8c8c);}',
            '#acctMask .acct-item-ico{background:color-mix(in srgb,var(--ds-accent,#1677ff) 12%,transparent);color:var(--ds-accent-text,#1677ff);}',
            '#acctMask .acct-subheader h4{color:var(--ds-text,#1f1f1f);}',
            '#acctMask .acct-input{background:var(--ds-bg-elev-1,#fff);border-color:var(--ds-line-2,#d9d9d9);color:var(--ds-text,#1f1f1f);}',
            '#acctMask .acct-back{color:var(--ds-text-2,#595959);}',
            '#acctMask .acct-back:hover{background:var(--ds-bg-hover,#ececf0);}',
            '#acctMask .acct-toast{background:var(--ds-bg-elev-1,#fff);color:var(--ds-text,#1f1f1f);}',

            '.dp{padding-bottom:6px;}',
            '.dp-sub{display:flex;align-items:center;gap:6px;padding:12px 0 4px;}',
            '.dp-sub h4{margin:0;font-size:15px;font-weight:600;color:var(--ds-text,#1f1f1f);}',
            '.dp-hero{display:flex;align-items:center;gap:12px;margin-top:12px;padding:14px;border-radius:12px;',
            '  background:linear-gradient(135deg,color-mix(in srgb,var(--ds-accent,#1e3c72) 16%,transparent),transparent);',
            '  border:1px solid var(--ds-line,#e8ecf2);}',
            '.dp-hero i{width:42px;height:42px;display:grid;place-items:center;border-radius:12px;font-size:20px;',
            '  background:var(--ds-bg-elev-1,#fff);color:var(--ds-accent-text,#2f6fbb);}',
            '.dp-hero b{display:block;font-size:14px;color:var(--ds-text,#1f1f1f);}',
            '.dp-hero span{display:block;margin-top:3px;font-size:12px;color:var(--ds-text-3,#8c8c8c);}',
            '.dp-kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px;}',
            '.dp-kpi{padding:10px;border-radius:10px;background:var(--ds-bg-elev-1,#fff);border:1px solid var(--ds-line,#eef0f3);text-align:center;}',
            '.dp-kpi b{display:block;font-size:17px;line-height:1.2;color:var(--ds-text,#1f1f1f);}',
            '.dp-kpi span{display:block;margin-top:2px;font-size:11px;color:var(--ds-text-3,#8c8c8c);}',
            '.dp-title{margin:16px 8px 6px;font-size:12px;font-weight:600;color:var(--ds-text-3,#8c8c8c);letter-spacing:.4px;}',
            '.dp-list{max-height:232px;overflow:auto;border:1px solid var(--ds-line,#eef0f3);border-radius:10px;background:var(--ds-bg-elev-1,#fff);}',
            '.dp-row{display:flex;align-items:center;gap:10px;padding:9px 12px;border-bottom:1px solid var(--ds-divider,#f4f5f7);font-size:13px;}',
            '.dp-row:last-child{border-bottom:0;}',
            '.dp-row i{color:var(--ds-accent-text,#2f6fbb);font-size:14px;width:16px;text-align:center;}',
            '.dp-row .dp-name{flex:1;min-width:0;color:var(--ds-text,#1f1f1f);}',
            '.dp-row .dp-count{color:var(--ds-text-3,#8c8c8c);font-size:12px;white-space:nowrap;}',
            '.dp-row .dp-delta{font-size:11px;white-space:nowrap;}',
            '.dp-up{color:var(--ds-ok,#52c41a);}',
            '.dp-add{color:var(--ds-accent-text,#1677ff);}',
            '.dp-nm{color:var(--ds-warn,#faad14);font-weight:600;}',
            '.dp-note{margin-top:10px;padding:10px 12px;border-radius:8px;font-size:12px;line-height:1.7;',
            '  background:var(--ds-bg-sunken,#f5f7fa);color:var(--ds-text-2,#595959);border:1px solid var(--ds-line,#eef0f3);}',
            '.dp-warn{margin-top:10px;padding:10px 12px;border-radius:8px;font-size:12px;line-height:1.7;',
            '  background:color-mix(in srgb,var(--ds-warn,#faad14) 12%,transparent);color:var(--ds-text,#7a5200);}',
            '.dp-actions{display:flex;gap:10px;margin-top:14px;}',
            '.dp-btn{flex:1;height:40px;border-radius:8px;border:1px solid transparent;font-size:14px;font-weight:500;cursor:pointer;font-family:inherit;}',
            '.dp-btn.primary{background:var(--ds-accent,#1677ff);color:var(--ds-accent-ink,#fff);}',
            '.dp-btn.primary:hover{filter:brightness(1.06);}',
            '.dp-btn.primary:disabled{opacity:.55;cursor:not-allowed;}',
            '.dp-btn.ghost{background:var(--ds-bg-elev-3,#eef0f3);color:var(--ds-text-2,#595959);}',
            '.dp-msg{margin-top:10px;font-size:12px;line-height:1.6;display:none;}',
            '.dp-msg.show{display:block;}',
            '.dp-msg.ok{color:var(--ds-ok,#3f9c35);}',
            '.dp-msg.err{color:var(--ds-danger,#ff4d4f);}',
            '.dp-drop{display:flex;flex-direction:column;align-items:center;gap:6px;margin-top:14px;padding:26px 16px;',
            '  border:1px dashed var(--ds-line-2,#cfd8e3);border-radius:12px;background:var(--ds-bg-elev-1,#fff);cursor:pointer;text-align:center;}',
            '.dp-drop:hover{border-color:var(--ds-accent,#1677ff);}',
            '.dp-drop i{font-size:26px;color:var(--ds-accent-text,#1677ff);}',
            '.dp-drop b{font-size:14px;color:var(--ds-text,#1f1f1f);}',
            '.dp-drop span{font-size:12px;color:var(--ds-text-3,#8c8c8c);line-height:1.6;}',
            '.dp-file{display:flex;align-items:center;gap:10px;margin-top:12px;padding:12px;border-radius:10px;',
            '  background:var(--ds-bg-elev-1,#fff);border:1px solid var(--ds-line,#eef0f3);}',
            '.dp-file i{font-size:20px;color:var(--ds-accent-text,#1677ff);}',
            '.dp-file b{display:block;font-size:13px;color:var(--ds-text,#1f1f1f);word-break:break-all;}',
            '.dp-file span{display:block;margin-top:2px;font-size:11px;color:var(--ds-text-3,#8c8c8c);}',
            '.dp-term{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:12px;padding:9px 12px;border-radius:9px;',
            '  background:var(--ds-bg-sunken,#f5f7fa);border:1px solid var(--ds-line,#eef0f3);font-size:12px;color:var(--ds-text-2,#595959);}',
            '.dp-term label{display:flex;align-items:center;gap:7px;cursor:pointer;font-weight:600;color:var(--ds-text,#1f1f1f);}',
            '.dp-term span{font-size:11px;color:var(--ds-text-3,#8c8c8c);}',
            '.dp-modes{display:flex;gap:8px;margin-top:10px;}',
            '.dp-mode{flex:1;display:flex;gap:8px;align-items:flex-start;padding:10px;border-radius:9px;cursor:pointer;',
            '  border:1px solid var(--ds-line,#e8ecf2);background:var(--ds-bg-elev-1,#fff);}',
            '.dp-mode input{margin-top:2px;}',
            '.dp-mode b{display:block;font-size:12px;color:var(--ds-text,#1f1f1f);}',
            '.dp-mode span{display:block;margin-top:2px;font-size:10px;line-height:1.5;color:var(--ds-text-3,#8c8c8c);}',
            '.dp-result{text-align:center;padding:18px 8px 4px;}',
            '.dp-result i{font-size:36px;color:var(--ds-ok,#3f9c35);}',
            '.dp-result h5{margin:8px 0 4px;font-size:16px;color:var(--ds-text,#1f1f1f);}',
            '.dp-result p{margin:0;font-size:12px;color:var(--ds-text-3,#8c8c8c);line-height:1.8;}'
        ].join('');
        var st = document.createElement('style');
        st.id = CSS_ID;
        st.textContent = css;
        document.head.appendChild(st);
    }

    function heroHtml(title, sub, icon) {
        return '<div class="dp-hero"><i class="bi ' + icon + '"></i><div><b>' + esc(title) + '</b><span>' + esc(sub) + '</span></div></div>';
    }

    function backHtml(title) {
        return '<div class="dp-sub"><button type="button" class="acct-back" data-dp="back" aria-label="返回"><i class="bi bi-chevron-left"></i></button><h4>' + esc(title) + '</h4></div>';
    }

    /* ---- 导出面板 ---- */
    function renderExport(host) {
        ensureCss();
        var c = collect();
        var total = 0;
        c.rows.forEach(function (r) { total += r.count; });
        var term = (SJ.Utils && SJ.Utils.getCurrentTerm) ? SJ.Utils.getCurrentTerm() : '';
        var deps = c.rows.filter(function (r) { return r.dep; });
        var biz = c.rows.filter(function (r) { return !r.dep; });

        function rowsHtml(list) {
            return list.map(function (r) {
                var unit = r.kind === 'terms' ? ' 个学期' : (r.kind === 'setting' ? ' 份' : ' 条');
                return '<div class="dp-row"><i class="bi ' + r.icon + '"></i>' +
                    '<span class="dp-name">' + esc(r.label) + '</span>' +
                    '<span class="dp-count">' + fmtNum(r.count) + unit + '</span></div>';
            }).join('');
        }

        host.innerHTML = backHtml('导出数据包') +
            heroHtml('办公室数据包 · .json', '当前学期：' + (fmtTerm(term) || '未设置'), 'bi-box-seam') +
            '<div class="dp-kpis">' +
              '<div class="dp-kpi"><b>' + fmtNum(c.rows.length) + '</b><span>数据集</span></div>' +
              '<div class="dp-kpi"><b>' + fmtNum(total) + '</b><span>记录</span></div>' +
              '<div class="dp-kpi"><b>' + fmtNum(statsOf(c.data).students) + '</b><span>学生</span></div>' +
            '</div>' +
            (biz.length ? '<div class="dp-title">办公室业务数据</div><div class="dp-list" style="max-height:205px;">' + rowsHtml(biz) + '</div>' : '') +
            (deps.length ? '<div class="dp-title">基础数据（用于对齐班级 / 学生 / 教师）</div><div class="dp-list" style="max-height:164px;">' + rowsHtml(deps) + '</div>' : '') +
            (c.rows.length ? '' : '<div class="dp-note">当前系统还没有可导出的数据，请先录入后再导出。</div>') +
            '<div class="dp-note">导出后直接存到「数据中心 \\ 当前学期 \\ 数据包」，不弹另存为窗口；导出完成后在「导出完成」窗口可一键打开所在文件夹。拿到文件后在主系统「系统设置 → 子系统数据导入 → 导入办公室数据包」选择它，即可把数据合并进主系统；账号与登录状态不会写入数据包。</div>' +
            '<div class="dp-actions">' +
              '<button type="button" class="dp-btn ghost" data-dp="back">返回</button>' +
              '<button type="button" class="dp-btn primary" data-dp="doExport"' + (c.rows.length ? '' : ' disabled') + '>导出数据包</button>' +
            '</div>' +
            '<div class="dp-msg" id="dpExpMsg"></div>';

        var msgEl = host.querySelector('#dpExpMsg');
        var btn = host.querySelector('[data-dp="doExport"]');
        function say(text, type) {
            msgEl.className = 'dp-msg show ' + (type || '');
            msgEl.textContent = text;
        }
        if (btn) btn.addEventListener('click', function () {
            var pkg = buildPackage();
            if (!pkg.counts.datasets) { say('没有可导出的数据。', 'err'); return; }
            btn.disabled = true;
            var old = btn.textContent;
            btn.textContent = '正在导出…';
            var name = fileName('数据包');
            saveText(JSON.stringify(pkg, null, 2), name, function (r) {
                btn.disabled = false;
                btn.textContent = old;
                if (r.ok) {
                    if (r.path && global.SJ && SJ.Utils && SJ.Utils.exportDone) {
                        SJ.Utils.exportDone(r.name, r.path);
                    }
                    say('已导出：' + r.name + '（' + pkg.counts.datasets + ' 个数据集 / ' + pkg.counts.records + ' 条记录）' +
                        (r.path ? ' · ' + r.path : ''), 'ok');
                } else if (r.canceled) {
                    say('已取消导出。', '');
                } else {
                    say('导出失败：' + (r.msg || '未知错误'), 'err');
                }
            });
        });
    }

    /* ---- 导入面板 ---- */
    function renderImport(host) {
        ensureCss();
        host.innerHTML = backHtml('导入数据包') +
            heroHtml('从数据包恢复 / 迁移', '支持本系统导出的数据包，也支持主系统反向导出的办公室数据包', 'bi-box-arrow-in-down') +
            '<label class="dp-drop" id="dpDrop">' +
              '<i class="bi bi-cloud-arrow-up"></i>' +
              '<b>选择数据包文件</b>' +
              '<span>仅支持 .json；文件只在本机读取，不会上传</span>' +
              '<input type="file" accept=".json,application/json" id="dpFile" hidden>' +
            '</label>' +
            '<div class="dp-note">导入只影响本系统数据，不会修改主系统；账号、密码与登录状态不会被数据包覆盖。</div>' +
            '<div class="dp-msg" id="dpImpMsg"></div>';

        var input = host.querySelector('#dpFile');
        var msgEl = host.querySelector('#dpImpMsg');
        function say(text, type) {
            msgEl.className = 'dp-msg show ' + (type || '');
            msgEl.textContent = text;
        }
        if (input) input.addEventListener('change', function () {
            var f = input.files && input.files[0];
            if (!f) return;
            var fr = new FileReader();
            fr.onload = function (e) {
                var pkg;
                try { pkg = JSON.parse(e.target.result); }
                catch (err) { say('文件不是有效的数据包（JSON 解析失败）。', 'err'); return; }
                var blockedMsg = blockReason(pkg);
                if (blockedMsg) { say(blockedMsg, 'err'); try { input.value = ''; } catch (e2) { } return; }
                var info = analyze(pkg);
                if (!info.recognized) {
                    say('这个文件里没有办公室可识别的数据集，请确认选择的是「办公室数据包」。', 'err');
                    return;
                }
                renderPreview(host, pkg, info, f.name);
            };
            fr.onerror = function () { say('文件读取失败，请重试。', 'err'); };
            fr.readAsText(f);
        });
    }

    function renderPreview(host, pkg, info, fileName, termOnly) {
        if (typeof termOnly !== 'boolean') termOnly = true;
        /* 预览按当前勾选状态重算：勾上只算该学期，取消算全量 */
        var scoped = filterByTerm(pkg, termOnly);
        var info2 = analyze(scoped.pkg);
        var termTarget = scoped.term;
        var deptWarn = '';
        if (info.dept && info.dept !== DEPT) {
            var dn = { office: '办公室', jwc: '教务处', cwc: '财务处', zwc: '总务处', cs: '校超市', sj: '实时教学运行' };
            deptWarn = '<div class="dp-warn">该数据包来源是「' + esc(dn[info.dept] || info.dept) + '」，不是办公室数据包。' +
                '导入后只会写入其中的共享数据（学生 / 教师 / 班级等），请确认是否继续。</div>';
        }
        var nmTotal = 0, stuRow = null;
        info2.rows.forEach(function (r) {
            if (r.nmMerge) nmTotal += r.nmMerge;
            if (r.key === 'STUDENTS') stuRow = r;
        });
        var nmWarn = '';
        if (nmTotal) {
            nmWarn = '<div class="dp-warn"><b>注意：' + fmtNum(nmTotal) + ' 条档案「同名但学号不同」</b><br>' +
                '这些人在本机已经存在（多为此前手工录入或从 Excel 导入，学号规则与数据包不一致）。' +
                '合并导入会按<b>姓名 + 班级</b>对齐，只补齐缺失字段与学号，<b>不会重复新增</b>' +
                (stuRow ? '；学生名册 ' + fmtNum(stuRow.localCount) + ' → <b>' + fmtNum(stuRow.finalCount) + '</b> 人' : '') +
                '。若确有同班同名的两个人，结果页会单独列出未合并的冲突条数。</div>';
        }
        var rows = info2.rows.map(function (r) {
            var delta;
            if (r.kind === 'terms') delta = '<span class="dp-delta dp-up">' + r.terms + ' 个学期</span>';
            else if (r.kind === 'setting') delta = '<span class="dp-delta dp-up">整份配置</span>';
            else delta = '<span class="dp-delta"><span class="dp-add">新增 ' + fmtNum(r.add) + '</span> · <span class="dp-up">' + (r.dep ? '对齐 ' : '更新 ') + fmtNum(r.upd) + '</span>' +
                (r.nmMerge ? ' · <span class="dp-nm">同名合并 ' + fmtNum(r.nmMerge) + '</span>' : '') + '</span>';
            return '<div class="dp-row"><i class="bi ' + r.icon + '"></i>' +
                '<span class="dp-name">' + esc(r.label) + '</span>' +
                '<span class="dp-count">包 ' + fmtNum(r.inCount) + ' / 本机 ' + fmtNum(r.localCount) + '</span>' +
                delta + '</div>';
        }).join('');

        host.innerHTML = backHtml('确认导入') +
            '<div class="dp-file"><i class="bi bi-file-earmark-code"></i><div><b>' + esc(fileName) + '</b>' +
              '<span>来源：' + esc(info.source) + '　·　导出时间：' + esc(fmtTime(info.exportedAt)) + '　·　版本 v' + esc(info.version) + '</span>' +
              '<span>数据包学期：' + esc(fmtTerm(info.term) || '未标注') + '　·　数据集：' + info2.recognized + ' 个　·　记录：' + fmtNum(info2.total) + ' 条</span>' +
            '</div></div>' +
            deptWarn + nmWarn +
            '<div class="dp-title">导入内容预览</div>' +
            '<div class="dp-list">' + rows + '</div>' +
            '<div class="dp-term">' +
              '<label><input type="checkbox" id="dpTermOnly"' + (termOnly ? ' checked' : '') + '>仅导入一个学期' +
                (termTarget ? '（' + esc(fmtTerm(termTarget)) + '）' : '') + '</label>' +
              '<span>' + (termOnly
                ? (scoped.dropped ? '其它学期 ' + fmtNum(scoped.dropped) + ' 条将跳过' : '包内只有该学期数据')
                : '合并包内全部学期') + '</span>' +
            '</div>' +
            '<div class="dp-modes">' +
              '<label class="dp-mode"><input type="radio" name="dpMode" value="merge" checked><span><b>合并导入（推荐）</b><span>按学期 / 编号 / 姓名对齐，同一条记录用包内内容更新，本机多出的记录保留</span></span></label>' +
              '<label class="dp-mode"><input type="radio" name="dpMode" value="overwrite"><span><b>覆盖导入</b><span>整表替换为包内内容，适合换电脑迁移或从备份恢复</span></span></label>' +
            '</div>' +
            '<div class="dp-note">基础数据（年级 / 班级 / 学生 / 教师）：合并导入只补齐空字段；覆盖导入按包内内容同步' +
              '（住校 / 走读、退学、班级、备注等），包内为空的字段保留本机值。导入后引用会自动对齐。</div>' +
            '<div class="dp-actions">' +
              '<button type="button" class="dp-btn ghost" data-dp="reselect">重新选择</button>' +
              '<button type="button" class="dp-btn primary" data-dp="doImport">开始导入</button>' +
            '</div>' +
            '<div class="dp-msg" id="dpImpMsg2"></div>';

        var msgEl = host.querySelector('#dpImpMsg2');
        function say(text, type) {
            msgEl.className = 'dp-msg show ' + (type || '');
            msgEl.textContent = text;
        }
        host.querySelector('[data-dp="reselect"]').addEventListener('click', function () { renderImport(host); });
        var termCb = host.querySelector('#dpTermOnly');
        if (termCb) termCb.addEventListener('change', function () { renderPreview(host, pkg, info, fileName, termCb.checked); });
        host.querySelector('[data-dp="doImport"]').addEventListener('click', function () {
            var modeEl = host.querySelector('input[name="dpMode"]:checked');
            var mode = modeEl ? modeEl.value : 'merge';
            var btn = host.querySelector('[data-dp="doImport"]');
            function runImport() {
                btn.disabled = true;
                btn.textContent = '正在导入…';
                say('正在写入，请稍候…', '');
                setTimeout(function () {
                    var res;
                    try { res = applyPackage(pkg, mode, { termOnly: termOnly }); }
                    catch (e) { res = { added: 0, updated: 0, keys: 0, failed: [msg(e)], dangling: 0 }; }
                    renderResult(host, res, info);
                }, 30);
            }
            if (mode !== 'overwrite') { runImport(); return; }
            /* 覆盖导入确认走应用内弹窗（SJ.Dialog.importConfirm），不再用 window.confirm：
               原生弹窗标题是进程名、样式也跟深色主题不搭。 */
            var warns = [];
            ((info && info.rows) || []).forEach(function (r) {
                if (r.dep || r.kind !== 'array') return;
                warns.push(r.label + '：本机 ' + fmtNum(r.localCount) + ' 条 → 包内 ' + fmtNum(r.inCount) + ' 条');
            });
            SJ.Dialog.importConfirm({
                title: '覆盖导入确认',
                summary: '<div style="line-height:1.7">覆盖导入会把下列数据集<b>整表替换</b>为包内内容，' +
                    '本机多出来的记录会被删除，<b>删除后不可撤销</b>。<br>' +
                    '基础数据（年级 / 班级 / 学生 / 教师）同样以包内为准：住校 / 走读、退学、班级、备注会被同步，' +
                    '包内为空的字段（如照片、地址）保留本机值。</div>',
                warnings: warns,
                okText: '确认覆盖导入',
                onConfirm: function () { runImport(); }
            });
        });
    }

    function renderResult(host, res, info) {
        var lines = [];
        lines.push('新增 ' + fmtNum(res.added) + ' 条，更新 ' + fmtNum(res.updated) + ' 条' +
            (res.same ? '，未变化 ' + fmtNum(res.same) + ' 条' : '') + '，写入 ' + res.keys + ' 个数据集');
        if (res.dropped) lines.push('📅 仅导入「' + fmtTerm(res.term) + '」，跳过其它学期 ' + fmtNum(res.dropped) + ' 条');
        if (res.nameMatched) lines.push('✓ 按「姓名 + 班级」匹配 ' + fmtNum(res.nameMatched) + ' 条：本机原有档案，未重复新增' + (res.reNo ? '，已补写学号/工号 ' + fmtNum(res.reNo) + ' 条' : ''));
        if (res.cleanTeachers || res.cleanStudents || res.cleanCourses || res.cleanById) {
            lines.push('✓ 智能去重：系统识别出同一人换了工号/编号的重复档案，已自动合并教职工 ' +
                fmtNum(res.cleanTeachers) + ' 条、学生 ' + fmtNum(res.cleanStudents) + ' 条，' +
                '清理重复任课安排 ' + fmtNum(res.cleanCourses) + ' 条、重复基础档案 ' +
                fmtNum(res.cleanById) + ' 条' + (res.cleanRefs ? '，并自动修正 ' +
                fmtNum(res.cleanRefs) + ' 处明细引用' : '') + '。证件号冲突且无法确认的已保留，不会误合并真同名。');
        }
        if (res.nameAmbig) lines.push('⚠ ' + fmtNum(res.nameAmbig) + ' 条同班同名有多人，未自动合并（已按新增处理），请人工核对');
        if (res.dangling) {
            var parts = [];
            Object.keys(res.danglingBy || {}).forEach(function (k) { parts.push(labelOf(k) + ' ' + fmtNum(res.danglingBy[k]) + ' 条'); });
            var who = (!res.stuCount && !res.teaCount)
                ? '本机名册为空，请先导入学生 / 教职工名册，再重新导入本数据包。'
                : '本机名册（学生 ' + fmtNum(res.stuCount) + ' / 教职工 ' + fmtNum(res.teaCount) + '）里没有这些人，多为人员删除或重新导入后遗留的旧明细。';
            lines.push('⚠ ' + fmtNum(res.dangling) + ' 条明细挂不上人员：' + (parts.join('、') || '—') + '。' + who);
        }
        if (res.failed && res.failed.length) lines.push('⚠ 未写入：' + res.failed.join('；'));
        var canClean = res.dangling > 0 && (res.stuCount || res.teaCount);
        host.innerHTML = backHtml('导入结果') +
            '<div class="dp-result"><i class="bi bi-check-circle-fill"></i>' +
              '<h5>导入完成</h5>' +
              '<p>' + lines.map(esc).join('<br>') + '</p>' +
            '</div>' +
            (canClean
                ? '<div class="dp-warn">上面这些明细指向的人员已经不在名册里（清空数据、重新导入名册后 id 会变），' +
                  '留着也只会显示空白姓名。可以一键删除它们，只删挂不上人的记录；' +
                  '<b>有金额或有实收的记录不会被删除</b>，其余数据不动。</div>'
                : '') +
            '<div class="dp-note">页面即将刷新以显示最新数据。若名册为空，请先在「教职工名册 / 学生名册」导入对应数据。</div>' +
            '<div class="dp-actions">' +
              (canClean ? '<button type="button" class="dp-btn ghost" data-dp="cleanOrphan">清理 ' + fmtNum(res.dangling) + ' 条孤儿明细</button>' : '') +
              '<button type="button" class="dp-btn primary" data-dp="done">完成</button>' +
            '</div>';
        var done = function () { location.reload(); };
        host.querySelector('[data-dp="done"]').addEventListener('click', done);
        var co = host.querySelector('[data-dp="cleanOrphan"]');
        if (co) co.addEventListener('click', function () {
            var parts = [];
            Object.keys(res.danglingBy || {}).forEach(function (k) { parts.push(labelOf(k) + ' ' + fmtNum(res.danglingBy[k]) + ' 条'); });
            SJ.Dialog.confirm(
                '将删除下面这些挂不上人员的明细，共 ' + fmtNum(res.dangling) + ' 条：\n' + parts.join('\n') +
                '\n\n删除后不可恢复，其余数据不受影响。',
                function () {
                    var r = cleanOrphans();
                    if (!r.ok) { SJ.Dialog.alert(r.msg, 'error'); return; }
                    res.dangling = 0; res.danglingBy = {};
                    renderResult(host, res, info);
                },
                null,
                '清理挂不上人员的明细'
            );
        });
        setTimeout(function () { if (!host.querySelector('[data-dp="cleanOrphan"]')) done(); }, 2200);
    }

    /* ================= 对外 ================= */
    global.SJ.DataPackage = {
        version: PKG_VERSION,
        dept: DEPT,
        spec: SPEC,
        collect: collect,
        build: buildPackage,
        analyze: analyze,
        apply: applyPackage,
        cleanOrphans: cleanOrphans,
        mount: function (kind, host, onBack) {
            if (!host) return;
            // 返回按钮在两种面板里都只在进入时渲染一次，之前没有绑定任何处理器，
            // 表现为“进了导出/导入面板后返回点不动、其他菜单项也点不动”（它们都在隐藏的列表视图里）。
            // 用事件委托绑在容器上，面板内部重绘后依然有效。
            host.__dpBack = (typeof onBack === 'function') ? onBack : null;
            if (!host.__dpBound) {
                host.__dpBound = true;
                host.addEventListener('click', function (e) {
                    var t = e.target && e.target.closest ? e.target.closest('[data-dp="back"]') : null;
                    if (!t || !host.contains(t)) return;
                    e.preventDefault();
                    if (typeof host.__dpBack === 'function') host.__dpBack();
                });
            }
            if (kind === 'export') renderExport(host);
            else renderImport(host);
        }
    };
})(window);
