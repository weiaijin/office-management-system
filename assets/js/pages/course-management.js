
SJ.onReady(function () {
    if (!SJ.Auth.guard()) return;
    var $content = Layout.render('course', { title: '课程管理', breadcrumb: '系统首页 / 课程管理' });
    $content.addClass('is-fill');   // 表格类页面：整页不滚，表格卡片内部滚动
    var esc = SJ.Utils.escape;


    // 教职工统一排序：学校领导 → 中文老师 → 缅文老师 → 佤文老师 → 后勤
    // 同一类别内按工号（R+日期+序号）→ 姓名排序，与全站规则一致
    function sortByTeacherNo(a, b) {
        return SJ.Utils.compareStaff(a, b);
    }

    // 课程管理只面向任课教师：统一口径——任教类别优先，其次职务/职称
    // 不再用「部门」判断：部门写「财务·超市」只代表兼管，中文老师兼超市会计不能算后勤
    var TEACHING_POS_KWS = ['教师', '老师', '班主任', '任课', '科任', '教研', '备课', '年级组长', '学科组长'];
    var SUPPORT_POS_KWS = ['厨房', '食堂', '炊事', '厨师', '帮厨', '超市', '保安', '门卫', '保洁', '清洁', '司机', '维修', '水电', '物业', '工勤', '后勤', '宿管', '宿舍阿姨'];
    function isTeachingStaff(t) {
        return SJ.Utils.isTeachingStaff(t);
    }

    // 是否「不带课」：名册中可手动开关（noTeach=true 不带课 / false 代课）
    // 未手动设置时按职务自动判断：任课教师默认代课，后勤等非任课岗位默认不带课
    function isNoTeach(t) {
        if (!t) return true;
        if (t.noTeach === true) return true;
        if (t.noTeach === false) return false;
        return !isTeachingStaff(t);
    }

    // 保存某位教职工的代课开关状态（按教师记录持久化，不改变其他字段）
    function setNoTeach(teacherId, noTeach) {
        var all = SJ.Dao.list(SJ.KEYS.TEACHERS) || [];
        for (var i = 0; i < all.length; i++) {
            if (all[i].id === teacherId) {
                all[i].noTeach = !!noTeach;
                SJ.Dao.save(SJ.KEYS.TEACHERS, all);
                return true;
            }
        }
        return false;
    }


    // ========== 数据加载 ==========
    var currentTerm = SJ.Utils.getCurrentTerm() || SJ.Utils.defaultTerm();
    var grades, classes, teachers, subjects, courses;

    function reloadData() {
        currentTerm = SJ.Utils.getCurrentTerm() || SJ.Utils.defaultTerm();

        // 班级对齐名册：先从学生补回缺失班级→修复年级悬空的幽灵班级→清理无引用残留班级
        if (typeof SJ.ensureClassesFromStudents === 'function') SJ.ensureClassesFromStudents(currentTerm);
        if (typeof SJ.repairDanglingClasses === 'function') SJ.repairDanglingClasses(currentTerm);
        if (typeof SJ.cleanupOrphanedClasses === 'function') SJ.cleanupOrphanedClasses(currentTerm);
        grades = SJ.Dao.listByTerm(SJ.KEYS.GRADES, currentTerm) || [];
        var gradeIds = {};
        grades.forEach(function (g) { gradeIds[g.id] = true; });

        // 仅保留名册中的班级：年级挂靠正确 + 本学期有学生引用（无学生时兜底显示全部，便于先建课后导入）
        // 退学学生不再占用班级名额
        var termStudents = (SJ.Dao.listByTerm(SJ.KEYS.STUDENTS, currentTerm) || [])
            .filter(function (s) { return !s.dropout; });
        var stuClassRefs = {};
        termStudents.forEach(function (s) { if (s.classId) stuClassRefs[s.classId] = true; });
        var hasStudents = Object.keys(stuClassRefs).length > 0;
        classes = (SJ.Dao.listByTerm(SJ.KEYS.CLASSES, currentTerm) || []).filter(function (c) {
            if (!gradeIds[c.gradeId]) return false;
            return !hasStudents || stuClassRefs[c.id];
        });
        teachers = SJ.Dao.listByTerm(SJ.KEYS.TEACHERS, currentTerm) || [];
        subjects = (SJ.Dao.list(SJ.KEYS.SUBJECTS) || [])
            .filter(function (s) { return s.enabled !== false; })
            .sort(function (a, b) { return (a.sort || 99) - (b.sort || 99); });
        courses = SJ.Dao.list(SJ.KEYS.COURSES) || [];
    }
    reloadData();


    // ========== 页面骨架（标题栏 + 筛选区固定，参考课程编排页）==========
    $content.html(
        '<div class="page-header is-actions-only">' +
        '  <div class="ds-head-actions">' +
        '    <button class="btn btn-primary btn-sm" id="btn-add-course">新增授课课程</button>' +
        '  </div>' +
        '</div>' +
        '<div class="panel">' +
          '<div class="panel-toolbar">' +
            '<div class="search-box">' +
              '<select class="form-select form-select-sm" id="filter-teacher"><option value="">全部教师</option></select>' +
              '<select class="form-select form-select-sm" id="filter-grade"><option value="">全部年级</option></select>' +
              '<select class="form-select form-select-sm" id="filter-subject"><option value="">全部学科</option></select>' +
              '<button class="btn btn-outline-secondary btn-sm" id="btn-reset-filter">重置筛选</button>' +
            '</div>' +
            '<div class="btn-group-action">' +
              '<button class="btn btn-outline-secondary btn-sm" id="btn-import-course" title="导入教师授课课程安排：同一教师+学期+年级+班级+学科已存在的自动跳过，未存在的自动新增">导入Excel</button>' +
              '<select class="form-select form-select-sm" id="course-export-mode" title="导出/模板方式：分工作表=一位教师一个工作表；综合=单个工作表"><option value="byteacher" selected>分工作表</option><option value="all">综合</option></select>' +
              '<button class="btn btn-outline-success btn-sm" id="btn-export-course" title="按当前筛选条件导出教师授课课程安排">导出Excel</button>' +
              '<div class="ds-more">' +
                '<button type="button" class="btn btn-sm btn-outline-secondary ds-more-btn" aria-haspopup="true" aria-expanded="false"><i class="bi bi-three-dots" aria-hidden="true"></i><span>更多</span></button>' +
                '<div class="ds-menu">' +
                  '<div class="ds-menu-label">其他操作</div>' +
                  '<button type="button" class="ds-menu-item" id="btn-template-course" title="下载导入模板，Excel 里填好后再点「导入Excel」"><i class="bi bi-file-earmark-arrow-down" aria-hidden="true"></i><span>下载模板</span></button>' +
                  '<div class="ds-menu-sep"></div>' +
                  '<button type="button" class="ds-menu-item is-danger" id="btn-batch-del"><i class="bi bi-trash3" aria-hidden="true"></i><span>删除选中</span></button>' +
                  '<button type="button" class="ds-menu-item is-danger" id="btn-clear-all" title="清除本学期全部授课课程安排"><i class="bi bi-eraser" aria-hidden="true"></i><span>清除</span></button>' +
                '</div>' +
              '</div>' +
              '<input type="file" id="courseImportFile" accept=".xlsx,.xls,.csv" class="d-none">' +
            '</div>' +
          '</div>' +
          /* 汇总条放在滚动容器（.table-card）之外，滚动表格时固定不动 */
          '<div id="course-stats" class="cm-stat-bar"></div>' +
          '<div class="table-card">' +
            '<div class="table-responsive cm-table-wrap">' +
              '<table class="data-table" id="courseTable">' +
                '<thead><tr>' +
                  '<th class="col-chk"><input type="checkbox" id="cb-all" title="全选反选所有教师行"></th>' +
                  '<th class="col-num">序号</th>' +
                  '<th>学期</th>' +
                  '<th>授课教师</th>' +
                  '<th>工号</th>' +
                  '<th>代课</th>' +
                  '<th>代课内容</th>' +
                  '<th>操作</th>' +
                '</tr></thead>' +
                '<tbody></tbody>' +
              '</table>' +
            '</div>' +
          '</div>' +
        '</div>'
    );


    // ========== 固定头布局同步（侧边栏收起/展开、窗口缩放时自动调整）==========
    function syncFixedHeadLayout() { /* 固定头已移除，保留空壳兼容调用 */ }
    syncFixedHeadLayout();
    $(window).off('resize.cmpage').on('resize.cmpage', syncFixedHeadLayout);

    // 侧边栏宽度变化：固定头已移除，保留空回调以兼容既有监听
    (function () {
        var $sb = $('#sidebar');
        if ($sb.length) {
            new MutationObserver(function () { syncFixedHeadLayout(); })
                .observe($sb[0], { attributes: true, attributeFilter: ['style'] });
        }
    })();


    // ========== 初始化筛选下拉==========
    function populateFilterSelects() {

        // 教师：显示当前学期任课教师（按工号去重，过滤后勤岗位）；是否代课由列表中的开关控制
        var termTeachers = (SJ.Dao.listByTerm(SJ.KEYS.TEACHERS, currentTerm) || []).filter(isTeachingStaff);
        var seenNos = {};
        var filterTeachers = [];
        termTeachers.forEach(function (t) {
            if (!t.teacherNo) { filterTeachers.push(t); return; }
            if (!seenNos[t.teacherNo]) { filterTeachers.push(t); seenNos[t.teacherNo] = true; }
        });
        var tOpt = '<option value="">全部教师</option>' + SJ.Utils.staffOptionGroups(filterTeachers, { placeholder: false });
        $('#filter-teacher').html(tOpt);


        // 年级
        var gOpt = '<option value="">全部年级</option>';
        grades.sort(function (a, b) { return (a.sort || 99) - (b.sort || 99); });
        grades.forEach(function (g) { gOpt += '<option value="' + g.id + '">' + esc(g.name) + '</option>'; });
        $('#filter-grade').html(gOpt);


        // 学科
        var sOpt = '<option value="">全部学科</option>';
        subjects.forEach(function (s) { sOpt += '<option value="' + s.id + '">' + esc(s.name) + '</option>'; });
        $('#filter-subject').html(sOpt);
    }
    populateFilterSelects();

    // 网格课表导入（timetable-grid-import.js 直接写库）完成后即时刷新本页，
    // 否则要切到别的页面再回来（整页重载）才看得到新课程 / 新的教师代课状态。
    document.addEventListener('sj:timetable-imported', function () {
        try {
            reloadData();
            populateFilterSelects();
            renderCourseTable();
        } catch (e) { /* 刷新失败不影响已落库的数据 */ }
    });


    // ========== 模态框：分步式填充 + 交互 ==========

    // 待保存清单（内存中，用户多次勾选后累加）
    var pendingList = [];
    var currentCat = 'CN'; // 当前选中的分类CN | MM_EN | WA
    var CAT_META = {
        CN:    { name: '中文类',     color: 'var(--ds-danger)', badgeBg: 'color-mix(in srgb,var(--ds-danger) 14%,transparent)',
                 match: function (subjName) { return ['佤语','佤数','佤文','缅文','英文'].indexOf(subjName) < 0; } },
        MM_EN: { name: '缅文/英文类', color: 'var(--ds-accent)', badgeBg: 'color-mix(in srgb,var(--ds-accent) 14%,transparent)',
                 match: function (subjName) { return subjName === '缅文' || subjName === '英文'; } },
        WA:    { name: '佤语类',     color: 'var(--ds-ok)', badgeBg: 'color-mix(in srgb,var(--ds-ok) 14%,transparent)',
                 match: function (subjName) { return subjName === '佤语' || subjName === '佤数' || subjName === '佤文'; } }
    };
    var teacherMap = {}, gradeMap = {}, classMap = {}, subjectMap = {};

    // 设置分类按钮高亮状态
    function setCatActive(cat) {
        currentCat = cat;
        $('.cm-cat-btn').each(function () {
            var c = $(this).data('cat');
            var meta = CAT_META[c];
            if (c === cat) {
                $(this).addClass('active');
            } else {
                $(this).removeClass('active');
            }
        });
        refreshOptList();
    }


    // 学期变化 →年级班级合并下拉（选项直接显示「五年级3班」）
    function refreshModalGradeOptions(term) {
        if (!term) {
            $('#cm-grade-class').html('<option value="" disabled selected hidden>请先选择学期</option>');
            return;
        }

        // 切到某学期前：确保该学期的年级存在+ 清理残留班级 + 从学生数据补回班级
        if (typeof SJ.ensureDefaultGrades === 'function') SJ.ensureDefaultGrades(term);
        if (typeof SJ.cleanupOrphanedClasses === 'function') SJ.cleanupOrphanedClasses(term);
        if (typeof SJ.ensureClassesFromStudents === 'function') SJ.ensureClassesFromStudents(term);
        if (typeof SJ.repairDanglingClasses === 'function') SJ.repairDanglingClasses(term);

        var termGrades = SJ.Dao.listByTerm(SJ.KEYS.GRADES, term) || [];
        termGrades.sort(function (a, b) { return (a.sort || 99) - (b.sort || 99); });

        // 严格以本学期学生名册为准：只保留名册中有学生的班级，以及这些班级所属的年级
        var _mStudents = SJ.Dao.listByTerm(SJ.KEYS.STUDENTS, term) || [];
        var _mRefs = {};
        _mStudents.forEach(function (s) { if (s.classId) _mRefs[s.classId] = true; });
        var termClasses = (SJ.Dao.listByTerm(SJ.KEYS.CLASSES, term) || []).filter(function (c) { return _mRefs[c.id]; });
        var usedGids = {};
        termClasses.forEach(function (c) { usedGids[c.gradeId] = true; });

        var opt = '';
        var hasAny = false;
        termGrades.forEach(function (g) {
            if (!usedGids[g.id]) return; // 名册中没有学生的年级不出现
            var sub = termClasses.filter(function (c) { return c.gradeId === g.id; });
            sub.sort(SJ.Utils.sortByClassName);
            opt += '<optgroup label="' + esc(g.name) + '">';
            sub.forEach(function (c) {
                opt += '<option value="' + g.id + '|' + c.id + '">' + esc(g.name + c.name) + '</option>';
            });
            opt += '</optgroup>';
            hasAny = true;
        });
        opt = (hasAny ? '<option value="" disabled selected hidden>请选择年级班级</option>' + opt
                      : '<option value="" disabled selected hidden>本学期学生名册中暂无年级班级</option>');
        $('#cm-grade-class').html(opt);
    }


    // 读取合并下拉中选中的年级/班级
    function getModalGradeClass() {
        var v = $('#cm-grade-class').val() || '';
        var parts = v.split('|');
        return { gid: parts[0] || '', cid: parts[1] || '' };
    }


    // 根据 学期 + 年级班级 + 当前分类，生成「X年级X班XX科」勾选选项列表
    function refreshOptList() {
        var term = currentTerm;
        var sel = getModalGradeClass();
        var gid = sel.gid;
        var cid = sel.cid;

        var box = $('#cm-opt-list');
        if (!term || !gid || !cid) {
            box.html('<div class="text-muted small cm-opt-empty">请先完成上方步骤（教师可先填；年级、班级必选），这里将自动生成具体选项</div>');
            updateAddBtnState();
            return;
        }

        var termGrades = term ? (SJ.Dao.listByTerm(SJ.KEYS.GRADES, term) || []) : grades;
        var termClasses = term ? (SJ.Dao.listByTerm(SJ.KEYS.CLASSES, term) || []) : classes;
        var gradeObj = termGrades.filter(function (g) { return g.id === gid; })[0] || { name: '未知年级' };
        var classObj = termClasses.filter(function (c) { return c.id === cid; })[0] || { name: '未知班级' };

        var catMeta = CAT_META[currentCat];
        var matchedSubjs = subjects.filter(function (s) { return catMeta.match(s.name); });
        if (matchedSubjs.length === 0) {
            box.html('<div class="text-muted small cm-opt-empty">当前学科分类下，系统中没有对应学科，请先到「学科管理」中添加</div>');
            updateAddBtnState();
            return;
        }


        // 查出已有课程（避免提示重复勾选）
        var term2 = term;
        var existingKeys = {};
        (SJ.Dao.list(SJ.KEYS.COURSES) || []).forEach(function (c) {
            if (c.term === term2 && c.gradeId === gid && c.classId === cid) {
                existingKeys[c.subjectId] = true;
            }
        });


        // 已在待保存清单里的也标一个
        var pendingKeys = {};
        pendingList.forEach(function (p) {
            if (p.term === term2 && p.gradeId === gid && p.classId === cid) pendingKeys[p.subjectId] = true;
        });

        var html = '<div class="cm-opt-grid">';
        matchedSubjs.forEach(function (s) {
            var labelText = gradeObj.name + classObj.name + s.name; // 一年级1班语文
            var dis = existingKeys[s.id];
            var inList = !dis && pendingKeys[s.id];
            var tagStr = '';
            if (dis) {
                tagStr = ' <span class="text-muted small">（已录入）</span>';
            } else if (inList) {
                tagStr = ' <span class="num-accent small">（已在清单）</span>';
            }
            html += '<label class="cm-opt-label' + (dis ? ' cm-opt-disabled' : '') + (inList ? ' in-list' : '') + '">' +
                '<input type="checkbox" class="cm-opt-cb" value="' + esc(s.id) + '" ' +
                'data-subject-name="' + esc(s.name) + '" data-grade-name="' + esc(gradeObj.name) + '" data-class-name="' + esc(classObj.name) + '"' +
                (dis ? ' disabled' : '') + '>' +
                '<span>' + esc(labelText) + '</span>' +
                '<span class="text-muted small">（满分' + (s.fullScore || 100) + '分）</span>' +
                tagStr +
                '</label>';
        });
        html += '</div>';
        box.html(html);
        updateAddBtnState();
    }


    // 更新「加入待保存清单」按钮可用状态
    function updateAddBtnState() {
        var cnt = $('.cm-opt-cb:checked:not(:disabled)').length;
        $('#cm-add-btn').prop('disabled', cnt === 0);
        $('#cm-opt-tip').text(cnt === 0 ? '请勾选选项' : '已选' + cnt + ' 项');
    }


    // 渲染待保存清单表格
    function renderPendingList() {
        var tbody = $('#cm-list-tbody');
        var catNameByKey = { CN: '中文类', MM_EN: '缅文/英文', WA: '佤语类' };
        if (pendingList.length === 0) {
            tbody.html('<tr><td colspan="6" class="empty-tip">清单为空，请在上方勾选后点击加入待保存清单</td></tr>');
        } else {
            var html = '';
            pendingList.forEach(function (p, i) {
                var meta = CAT_META[p.catKey] || { color: 'var(--ds-text-2)', badgeBg: 'transparent' };
                html += '<tr>' +
                    '<td>' + (i + 1) + '</td>' +
                    '<td><span class="cm-cat-badge" data-cat="' + p.catKey + '">' + catNameByKey[p.catKey] + '</span></td>' +
                    '<td>' + esc(p.gradeName) + '</td>' +
                    '<td>' + esc(p.className) + '</td>' +
                    '<td>' + esc(p.subjectName) + '</td>' +
                    '<td><button type="button" class="btn btn-outline-danger btn-sm cm-list-remove" data-idx="' + i + '">移除</button></td>' +
                    '</tr>';
            });
            tbody.html(html);
        }
        $('#cm-list-count').text(pendingList.length);
    }


    function populateModalSelects() {

        // 教师：显示当前学期「代课」状态为开启的教职工；不带课的教师不出现在授课教师下拉中
        var termTList = (SJ.Dao.listByTerm(SJ.KEYS.TEACHERS, currentTerm) || []).filter(function (t) { return !isNoTeach(t); });
        var seenNo = {};
        var modalTeachers = [];
        termTList.forEach(function (t) {
            if (!t.teacherNo) { modalTeachers.push(t); return; }
            if (!seenNo[t.teacherNo]) { modalTeachers.push(t); seenNo[t.teacherNo] = true; }
        });
        modalTeachers.sort(sortByTeacherNo);
        var tOpt;
        if (modalTeachers.length === 0) {

            // 当前学期未导入教职工名册，下拉框置空并给出提示
            tOpt = '<option value="" disabled selected hidden>本学期未导入教职工名册，请先到「名册」导入</option>';
        } else {
            tOpt = '<option value="" disabled selected hidden>请选择教师</option>'
                + SJ.Utils.staffOptionGroups(modalTeachers, { placeholder: false });
        }
        $('#cm-teacher').html(tOpt);


        // 年级下拉（按学期）
        refreshModalGradeOptions(currentTerm);


        // 4. 默认分类按钮激活状态
        setCatActive('CN');


        // 5. 清空待保存清单+ 「X年级X班XX科」选项
        pendingList = [];
        renderPendingList();
        refreshOptList();
    }

    function getFilteredCourses() {
        reloadData();
        var fTerm = currentTerm;
        var fTeacher = $('#filter-teacher').val();
        var fGrade = $('#filter-grade').val();
        var fSubject = $('#filter-subject').val();

        return courses.filter(function (c) {
            if (fTerm && c.term !== fTerm) return false;
            if (fTeacher && c.teacherId !== fTeacher) return false;
            if (fGrade && c.gradeId !== fGrade) return false;
            if (fSubject && c.subjectId !== fSubject) return false;
            return true;
        });
    }

    function renderCourseTable() {
        var list = getFilteredCourses();
        (SJ.Dao.list(SJ.KEYS.TEACHERS) || []).forEach(function (t) { teacherMap[t.id] = t; });
        grades.forEach(function (g) { gradeMap[g.id] = g; });
        classes.forEach(function (c) { classMap[c.id] = c; });
        (SJ.Dao.list(SJ.KEYS.SUBJECTS) || []).forEach(function (s) { subjectMap[s.id] = s; });


        // 统计信息
        var teacherSet = {}, gradeSet = {}, classSet = {}, subjectSet = {};
        list.forEach(function (c) {
            if (c.teacherId) teacherSet[c.teacherId] = true;
            if (c.gradeId) gradeSet[c.gradeId] = true;
            if (c.classId) classSet[c.classId] = true;
            if (c.subjectId) subjectSet[c.subjectId] = true;
        });
        $('#course-stats').html(
            '共 <b class="num-accent">' + list.length + '</b> 条课程分配，' +
            '涉及 <b>' + Object.keys(teacherSet).length + '</b> 位教师，' +
            '<b>' + Object.keys(gradeSet).length + '</b> 个年级，' +
            '<b>' + Object.keys(classSet).length + '</b> 个班级，' +
            '<b>' + Object.keys(subjectSet).length + '</b> 门学科'
        );

        var tbody = '';

        // ===== 按(学期 + 教师) 分组合并：一位教师本学期所有代课合并到一行 =====
        var groupMap = {};     // key -> [course]
        var groupKeys = [];    // 保留首次出现顺序，便于排序
        list.forEach(function (c) {
            var key = (c.term || '') + '||' + (c.teacherId || '');
            if (!groupMap[key]) { groupMap[key] = []; groupKeys.push({ key: key, term: c.term || '', teacherId: c.teacherId || '' }); }
            groupMap[key].push(c);
        });

        // ===== 自动载入教职工名册：即使该教师尚未安排代课，也直接显示序号/学期/教师姓名/工号 =====
        // 仅在未按年级/学科筛选时补充，避免筛选结果里混入无关教师
        var fTeacher = $('#filter-teacher').val();
        var fGrade = $('#filter-grade').val();
        var fSubject = $('#filter-subject').val();
        if (!fGrade && !fSubject) {
            var baseTerm = currentTerm;
            var selT = fTeacher ? (teacherMap[fTeacher] || null) : null;
            var existNo = {}, existId = {};
            groupKeys.forEach(function (g) {
                if (g.term !== baseTerm) return;
                var gt = teacherMap[g.teacherId];
                if (gt && gt.teacherNo) existNo[gt.teacherNo] = true;
                existId[g.teacherId] = true;
            });
            var addedNo = {};
            (SJ.Dao.listByTerm(SJ.KEYS.TEACHERS, baseTerm) || []).forEach(function (t) {
                if (selT) {
                    if (selT.teacherNo ? (t.teacherNo !== selT.teacherNo) : (t.id !== selT.id)) return;
                }
                if (t.teacherNo ? (existNo[t.teacherNo] || addedNo[t.teacherNo]) : existId[t.id]) return;
                if (t.teacherNo) addedNo[t.teacherNo] = true;
                var key = baseTerm + '||' + t.id;
                groupMap[key] = [];
                groupKeys.push({ key: key, term: baseTerm, teacherId: t.id });
            });
        }

        if (groupKeys.length === 0) {
            tbody = '<tr><td colspan="8" class="empty-tip">当前学期暂无教职工和课程记录，请先在「名册」导入教职工，或点击工具条上「新增授课课程」添加</td></tr>';
        } else {

            // 排序分组：学期→教师工号（按日期+序号数字排序）
            groupKeys.sort(function (a, b) {
                if (a.term !== b.term) return a.term.localeCompare(b.term);
                var ta = teacherMap[a.teacherId] || { teacherNo: '', name: '' };
                var tb = teacherMap[b.teacherId] || { teacherNo: '', name: '' };
                return sortByTeacherNo(ta, tb);
            });

            groupKeys.forEach(function (g, i) {
                var courses = groupMap[g.key];
                var t = teacherMap[g.teacherId] || { name: '-', teacherNo: '-' };


                // 组内排序：年级→班级 →学科
                courses.sort(function (a, b) {
                    var ga = (gradeMap[a.gradeId] || { sort: 99 }).sort || 99;
                    var gb = (gradeMap[b.gradeId] || { sort: 99 }).sort || 99;
                    if (ga !== gb) return ga - gb;
                    var cla = classMap[a.classId] || { name: '' };
                    var clb = classMap[b.classId] || { name: '' };
                    var d = SJ.Utils.sortByClassName(cla, clb);
                    if (d !== 0) return d;
                    var sa = (subjectMap[a.subjectId] || { sort: 99 }).sort || 99;
                    var sb = (subjectMap[b.subjectId] || { sort: 99 }).sort || 99;
                    return sa - sb;
                });


                // 渲染代课内容子项（文本+ 单条删除）；三列排布，避免单列过长
                var itemsHtml = courses.length ? '<div class="cm-items">' + courses.map(function (c) {
                    var gr = gradeMap[c.gradeId] || { name: '-' };
                    var cl = classMap[c.classId] || { name: '-' };
                    var su = subjectMap[c.subjectId] || { name: '-' };
                    // 来源说明属于后台机制，不写在每条后面；只保留真正需要老师看的备注（如班会固定规则）
                    var noteText = (c.note && c.note !== '课表导入自动建立') ? c.note : '';
                    var note = noteText ? '<span class="text-muted small">' + esc(noteText) + '</span>' : '';
                    var label = gr.name + cl.name + ' · ' + su.name;
                    return '<div class="cm-item">' +
                        '<span title="' + esc(label) + '">' + esc(label) + ' ' + note + '</span>' +
                        '<button type="button" class="btn btn-del-one" data-id="' + esc(c.id) + '" title="移除此条代课"><i class="bi bi-x"></i></button>' +
                        '</div>';
                }).join('') + '</div>' : '<span class="text-muted small">（暂无代课）</span>';

                var noTeach = isNoTeach(t);
                tbody += '<tr' + (noTeach ? ' class="subj-off"' : '') + '>' +
                    '<td>' + (courses.length ? '<input type="checkbox" class="row-cb" data-key="' + esc(g.key) + '" title="选中本行所有代课">' : '') + '</td>' +
                    '<td>' + (i + 1) + '</td>' +
                    '<td>' + esc(g.term || '-') + '</td>' +
                    '<td>' + esc(t.name || '-') + '</td>' +
                    '<td>' + esc(t.teacherNo || '-') + '</td>' +
                    '<td>' +
                      '<div class="form-check form-switch d-flex align-items-center justify-content-center gap-1 m-0">' +
                        '<input class="form-check-input cm-teach-switch m-0" type="checkbox" role="switch" id="cmteach_' + i + '" data-teacher-id="' + esc(g.teacherId) + '"' + (noTeach ? '' : ' checked') + '>' +
                        '<label class="form-check-label" for="cmteach_' + i + '">' + (noTeach ? '不带课' : '代课') + '</label>' +
                      '</div>' +
                    '</td>' +
                    '<td>' + itemsHtml + '</td>' +
                    '<td>' + (courses.length
                        ? '<button class="btn btn-outline-danger btn-sm btn-del-teacher" data-term="' + esc(g.term) + '" data-teacher-id="' + esc(g.teacherId) + '" title="删除该教师本学期全部代课">删除全部</button>'
                        : '<span class="text-muted small">—</span>') + '</td>' +
                    '</tr>';
            });
        }
        $('#courseTable tbody').html(tbody);
        updateBatchCount();
        // 空数据守卫：当前学期无课程安排时禁用导出、清除（模板始终可用）
        var hasTermCourses = !!currentTerm && (courses || []).some(function (c) { return c.term === currentTerm; });
        SJ.Utils.emptyActionGuard(!hasTermCourses, ['#btn-export-course'], ['#cm-list-clear', '#btn-clear-all']);
    }
    renderCourseTable();


    // 筛选：年级变化 →重新渲染
    $content.on('change', '#filter-grade', renderCourseTable);


    // 任一筛选变化→重新渲染
    $content.on('change', '#filter-teacher, #filter-subject', renderCourseTable);


    // 重置筛选
    $content.on('click', '#btn-reset-filter', function () {
        $('#filter-teacher').val('');
        $('#filter-grade').val('');
        $('#filter-subject').val('');
        renderCourseTable();
    });


    // 事件：分类按钮切换
    $('body').on('click', '.cm-cat-btn', function () {
        setCatActive($(this).data('cat'));
    });


    // 事件：年级班级变化 → 刷新选项
    $('body').on('change', '#cm-grade-class', refreshOptList);


    // 事件：选项勾选→更新加入按钮
    $('body').on('change', '.cm-opt-cb', updateAddBtnState);


    // 事件：全选清空 选项
    $('body').on('click', '#cm-opt-all', function () { $('.cm-opt-cb:not(:disabled)').prop('checked', true); updateAddBtnState(); });
    $('body').on('click', '#cm-opt-none', function () { $('.cm-opt-cb').prop('checked', false); updateAddBtnState(); });


    // 事件：加入待保存清单
    $('body').on('click', '#cm-add-btn', function () {
        var term = currentTerm;
        var sel = getModalGradeClass();
        var gid = sel.gid;
        var cid = sel.cid;
        if (!term || !gid || !cid) { SJ.Utils.alert('请先选择年级班级'); return; }
        var added = 0, dup = 0;
        $('.cm-opt-cb:checked:not(:disabled)').each(function () {
            var sid = $(this).val();

            // 判重：已在清单里的不再重复加入
            var exists = pendingList.findIndex(function (x) {
                return x.term === term && x.gradeId === gid && x.classId === cid && x.subjectId === sid;
            });
            if (exists >= 0) { dup++; return; }
            pendingList.push({
                term: term,
                gradeId: gid,
                gradeName: $(this).data('grade-name'),
                classId: cid,
                className: $(this).data('class-name'),
                subjectId: sid,
                subjectName: $(this).data('subject-name'),
                catKey: currentCat
            });
            added++;
        });
        if (added === 0 && dup === 0) { SJ.Utils.alert('请先勾选要添加的班级学科选项'); return; }
        renderPendingList();

        // 加入完后清空勾选，方便继续下一批
        $('.cm-opt-cb').prop('checked', false);
        updateAddBtnState();
        var tip = '已加入清单' + added + ' 条';
        if (dup > 0) tip += '（' + dup + '）条已在清单中，已跳过';
        SJ.Utils.alert(tip);
    });


    // 事件：待保存清单中移除某一条
    $('body').on('click', '.cm-list-remove', function () {
        var idx = parseInt($(this).data('idx'), 10);
        if (idx >= 0 && idx < pendingList.length) {
            pendingList.splice(idx, 1);
            renderPendingList();
            refreshOptList();
        }
    });


    // 事件：清空清单
    $('body').on('click', '#cm-list-clear', function () {
        var termCourses = (SJ.Dao.list(SJ.KEYS.COURSES) || []).filter(function (c) { return currentTerm && c.term === currentTerm; });
        if (termCourses.length === 0) { SJ.Utils.alert('系统暂无数据，不支持导出/清除', 'warning'); return; }
        if (pendingList.length === 0) return;
        SJ.Utils.confirm('确定清空待保存清单（' + pendingList.length + ' 条）吗？', function () {
            pendingList = [];
            renderPendingList();
            refreshOptList();
        });
    });


    // 代课开关：开启=该教师代课；关闭=不带课（不导出、不进入下载模板）
    $content.on('change', '.cm-teach-switch', function () {
        var tid = $(this).data('teacher-id');
        var teaching = $(this).prop('checked');
        setNoTeach(tid, !teaching);
        reloadData();
        renderCourseTable();
    });


    // ========== 导入 / 导出 Excel ==========
    var COURSE_XLSX_HEADERS = [
        { key: 'seq',         text: '序号',     w: 8 },
        { key: 'term',        text: '学期',     w: 36, maxW: 44 },
        { key: 'teacherNo',   text: '教师工号', w: 22 },
        { key: 'teacherName', text: '教师姓名', w: 16 },
        { key: 'gradeName',   text: '年级',     w: 14 },
        { key: 'className',   text: '班级',     w: 14 },
        { key: 'subjectName', text: '学科',     w: 16 },
        { key: 'note',        text: '备注',     w: 24, maxW: 40 }
    ];

    function buildCourseMaps() {
        var teacherMap = {}, gradeMap = {}, classMap = {}, subjectMap = {};
        (SJ.Dao.list(SJ.KEYS.TEACHERS) || []).forEach(function (t) { teacherMap[t.id] = t; });
        (SJ.Dao.list(SJ.KEYS.GRADES) || []).forEach(function (g) { gradeMap[g.id] = g; });
        (SJ.Dao.list(SJ.KEYS.CLASSES) || []).forEach(function (c) { classMap[c.id] = c; });
        (SJ.Dao.list(SJ.KEYS.SUBJECTS) || []).forEach(function (s) { subjectMap[s.id] = s; });
        return { teacherMap: teacherMap, gradeMap: gradeMap, classMap: classMap, subjectMap: subjectMap };
    }

    // 生成不重复的 Excel 工作表名称（清洗非法字符、限制31字符、同名自动加序号）
    function makeUniqueSheetNamer() {
        var used = {};
        return function (base) {
            var nm = String(base || '未命名教师').replace(/[:\\\/\?\*\[\]]/g, '_').substring(0, 31);
            if (!used[nm]) { used[nm] = 1; return nm; }
            var stem = nm.substring(0, 28), n = 2;
            while (used[stem + '_' + n]) n++;
            nm = stem + '_' + n;
            used[nm] = 1;
            return nm;
        };
    }

    // 按学杂费管理/学生名册的导出口径生成课程工作表：
    // R1 红色 20 号标题（合并整行）、R2 浅蓝底 14 号加粗表头、14 号数据行、细黑表格线、A4 横向
    function buildCourseSheet(headerDefs, dataRows, title, opts) {
        opts = opts || {};
        var XLSX = ExcelExport.XLSX;
        var COLS = headerDefs.length;
        // R1 标题、R2 表头（序号/学期/教师工号/教师姓名/年级/班级/学科/备注）、R3 起数据
        var aoa = [[title], headerDefs.map(function (h) { return h.text; })].concat(dataRows);
        var ws = XLSX.utils.aoa_to_sheet(aoa);
        ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: COLS - 1 } }];
        if (!opts.template) {
            var schoolName = (SJ.SCHOOL && SJ.SCHOOL.nameCN) || '';
            var foot = ExcelExport.appendFooterRows(aoa, COLS, schoolName);
            ws = XLSX.utils.aoa_to_sheet(aoa);
            ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: COLS - 1 } }].concat(foot.merges);
        }

        // 列宽按内容自适应：中文按 2 个字符宽度计算，取表头与数据最大值，并设最小/最大宽度
        function cellUnits(v) {
            var s = String(v === null || v === undefined ? '' : v);
            var u = 0;
            for (var i = 0; i < s.length; i++) {
                u += /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(s.charAt(i)) ? 2 : 1;
            }
            return u;
        }
        var widths = headerDefs.map(function (h, ci) {
            var max = cellUnits(h.text) + 4;
            dataRows.forEach(function (row) {
                var u = cellUnits(row[ci]);
                if (u > max) max = u;
            });
            var w = Math.max(Math.ceil(max * 1.2), h.w || 6);
            if (h.maxW) w = Math.min(w, h.maxW);
            return w;
        });
        ws['!cols'] = widths.map(function (w) { return { wch: w }; });
        ws['!freeze'] = { xSplit: '0', ySplit: '2', topLeftCell: 'A3', activePane: 'bottomLeft', state: 'frozen' };

        var _thin = {
            top:    { style: 'thin', color: { rgb: '00000000' } },
            bottom: { style: 'thin', color: { rgb: '00000000' } },
            left:   { style: 'thin', color: { rgb: '00000000' } },
            right:  { style: 'thin', color: { rgb: '00000000' } }
        };
        var _center = { horizontal: 'center', vertical: 'center', wrapText: true };
        var _left   = { horizontal: 'left',   vertical: 'center', wrapText: true };
        var _stTitle = { font: { bold: true, name: '等线', sz: 20, color: { rgb: '00D32F2F' } }, alignment: _center };
        var _stHead  = { font: { bold: true, name: '等线', sz: 14 },
                         fill: { patternType: 'solid', fgColor: { rgb: '00D9E1F2' } },
                         alignment: _center, border: _thin };
        var _stData  = { font: { name: '等线', sz: 14 }, alignment: _center, border: _thin };
        var _stDataLeft = { font: { name: '等线', sz: 14 }, alignment: _left, border: _thin };
        var _footStart = opts.template ? aoa.length : (aoa.length - 4);   // 落款起始行（模板无落款）

        for (var r = 0; r < aoa.length; r++) {
            for (var c = 0; c < COLS; c++) {
                var addr = XLSX.utils.encode_cell({ r: r, c: c });
                if (!ws[addr]) ws[addr] = { t: 's', v: '' };
                if (r === 0) ws[addr].s = _stTitle;
                else if (r === 1) ws[addr].s = _stHead;
                else if (r >= _footStart) {
                    // 落款：空行不加样式；签字行 14 号加粗左对齐；校名/日期 16 号加粗右对齐
                    var _isFoot = r >= aoa.length - 2;
                    ws[addr].s = { font: { bold: true, name: '等线', sz: _isFoot ? 16 : 14 },
                                   alignment: { horizontal: _isFoot ? 'right' : 'left', vertical: 'center' } };
                }
                else ws[addr].s = (c === COLS - 1) ? _stDataLeft : _stData;
            }
        }
        ws['!rows'] = [];
        for (var hr = 0; hr < aoa.length; hr++) {
            var lines = 1;
            if (hr > 1) {
                for (var cc = 0; cc < COLS; cc++) {
                    // 14 号字实际占位比默认 11 号字宽，按 1.3 倍估算换行行数
                    var need = Math.ceil(cellUnits(aoa[hr][cc]) * 1.3 / Math.max(widths[cc], 1));
                    if (need > lines) lines = need;
                }
            }
            ws['!rows'].push({ hpt: hr === 0 ? 34 : (lines > 1 ? 25 + (lines - 1) * 20 : 25) });
        }
        ws['!pageSetup'] = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
        ws['!printHeader'] = '2:2';
        ws['!margins'] = { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 };
        return ws;
    }

    // 统一标题：学年 + 校名 + 学期 + 课程管理（可附加教师/导入模板等说明）
    function courseSheetTitle(termLabel, suffix) {
        var tail = '课程管理' + (suffix ? '    ' + suffix : '');
        if (ExcelExport.splitTermParts(termLabel)) return ExcelExport.buildExportTitle(termLabel, tail);
        var schoolName = (SJ.SCHOOL && SJ.SCHOOL.nameCN) || '';
        return schoolName + (termLabel || '') + tail;
    }

    // 行对象 → Excel 行数组
    function courseRowsToAoa(rows) {
        return rows.map(function (r) {
            return COURSE_XLSX_HEADERS.map(function (h) { return r[h.key]; });
        });
    }

    // 导出当前筛选结果：一条课程分配一行，可直接修改后再导入
    // 综合 = 单个工作表；分工作表 = 每位教师一个工作表
    $content.on('click', '#btn-export-course', function () {
        var termCourses = (SJ.Dao.list(SJ.KEYS.COURSES) || []).filter(function (c) { return currentTerm && c.term === currentTerm; });
        if (termCourses.length === 0) { SJ.Utils.alert('系统暂无数据，不支持导出/清除', 'warning'); return; }
        if (typeof ExcelExport === 'undefined' || !ExcelExport.XLSX) {
            SJ.Utils.alert('Excel 组件未加载完成，请刷新页面后重试', 'error');
            return;
        }
        var list = getFilteredCourses();
        var maps = buildCourseMaps();
        // 不带课的教职工不参与导出（综合 / 分工作表均排除）
        list = list.filter(function (c) { return !isNoTeach(maps.teacherMap[c.teacherId]); });
        if (list.length === 0) {
            SJ.Utils.alert('当前筛选条件下没有可导出的课程分配记录', 'warning');
            return;
        }
        var mode = $('#course-export-mode').val() || 'byteacher';
        var termForName = currentTerm || '';
        var termLabel = termForName || '全部学期';

        function courseRow(c, idx) {
            var t = maps.teacherMap[c.teacherId] || {};
            var g = maps.gradeMap[c.gradeId] || {};
            var cl = maps.classMap[c.classId] || {};
            var s = maps.subjectMap[c.subjectId] || {};
            return {
                seq: idx + 1,
                term: c.term || '',
                teacherNo: t.teacherNo || '',
                teacherName: t.name || '',
                gradeName: g.name || '',
                className: cl.name || '',
                subjectName: s.name || '',
                note: c.note || ''
            };
        }

        if (mode === 'byteacher') {
            // 一个老师一个工作表：按教师工号归组（同一人跨学期也只有一张表），无工号时按教师ID
            var groups = {}, groupOrder = [];
            list.forEach(function (c) {
                var t = maps.teacherMap[c.teacherId] || {};
                var k = t.teacherNo ? ('no:' + t.teacherNo) : ('id:' + c.teacherId);
                if (!groups[k]) {
                    groups[k] = { teacherId: c.teacherId, courses: [] };
                    groupOrder.push(k);
                }
                groups[k].courses.push(c);
            });
            groupOrder.sort(function (a, b) {
                var ta = maps.teacherMap[groups[a].teacherId] || {};
                var tb = maps.teacherMap[groups[b].teacherId] || {};
                return sortByTeacherNo(ta, tb);
            });

            var XLSX = ExcelExport.XLSX;
            var wb = XLSX.utils.book_new();
            var uniqueSheetName = makeUniqueSheetNamer();

            groupOrder.forEach(function (k) {
                var grp = groups[k];
                var t = maps.teacherMap[grp.teacherId] || {};
                grp.courses.sort(function (a, b) {
                    if ((a.term || '') !== (b.term || '')) return (a.term || '').localeCompare(b.term || '');
                    var ga = (maps.gradeMap[a.gradeId] || { sort: 99 }).sort || 99;
                    var gb = (maps.gradeMap[b.gradeId] || { sort: 99 }).sort || 99;
                    if (ga !== gb) return ga - gb;
                    var cla = (maps.classMap[a.classId] || { name: '' }).name || '';
                    var clb = (maps.classMap[b.classId] || { name: '' }).name || '';
                    var d = cla.localeCompare(clb, 'zh-CN');
                    if (d !== 0) return d;
                    var sa = (maps.subjectMap[a.subjectId] || { sort: 99 }).sort || 99;
                    var sb = (maps.subjectMap[b.subjectId] || { sort: 99 }).sort || 99;
                    return sa - sb;
                });

                var rows = grp.courses.map(function (c, idx) { return courseRow(c, idx); });
                var sheetTitle = courseSheetTitle(termLabel);
                var ws = buildCourseSheet(COURSE_XLSX_HEADERS, courseRowsToAoa(rows), sheetTitle);
                var baseName = t.name || t.teacherNo;
                XLSX.utils.book_append_sheet(wb, ws, uniqueSheetName(baseName));
            });

            try {
                var wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
                var blob = new Blob([wbout], { type: 'application/octet-stream' });
                var fname = ExcelExport.makeFileName(termForName, '课程安排');
                SJ.FileSaver.save(blob, fname);
                SJ.Utils.alert('导出成功', 'success');
            } catch (e) {
                SJ.Utils.alert('导出失败：' + (e && e.message ? e.message : e), 'error');
            }
            return;
        }

        var rows = list.map(function (c, idx) { return courseRow(c, idx); });
        var fileName = ExcelExport.makeFileName(termForName, '课程安排');
        try {
            var XLSX2 = ExcelExport.XLSX;
            var wb2 = XLSX2.utils.book_new();
            var ws2 = buildCourseSheet(COURSE_XLSX_HEADERS, courseRowsToAoa(rows), courseSheetTitle(termLabel));
            XLSX2.utils.book_append_sheet(wb2, ws2, '课程安排');
            var wbout2 = XLSX2.write(wb2, { bookType: 'xlsx', type: 'array' });
            SJ.FileSaver.save(new Blob([wbout2], { type: 'application/octet-stream' }), fileName);
            SJ.Utils.alert('导出成功', 'success');
        } catch (e2) {
            SJ.Utils.alert('导出失败：' + (e2 && e2.message ? e2.message : e2), 'error');
        }
    });

    $content.on('click', '#btn-import-course', function () {
        $('#courseImportFile').val('').click();
    });

    // 下载导入模板：表头与本页「导出Excel」一致
    // 教师信息自动同步当前学期教职工名册：序号 / 学期 / 教师工号 / 教师姓名 预填，代课内容（年级/班级/学科）留空待填
    // 综合 = 所有教师一个工作表；分工作表 = 一位教师一个工作表
    $content.on('click', '#btn-template-course', function () {
        if (typeof ExcelExport === 'undefined' || !ExcelExport.XLSX) {
            SJ.Utils.alert('Excel 组件未加载完成，请刷新页面后重试', 'error');
            return;
        }
        var term = currentTerm || SJ.Utils.getCurrentTerm() || SJ.Utils.defaultTerm();
        var mode = $('#course-export-mode').val() || 'byteacher';
        var termTeachers = (SJ.Dao.listByTerm(SJ.KEYS.TEACHERS, term) || []).filter(function (t) { return !isNoTeach(t); });

        // 与筛选下拉一致：按工号去重（无工号的教师保留）
        var seenNo = {}, tplTeachers = [];
        termTeachers.forEach(function (t) {
            if (!t.teacherNo) { tplTeachers.push(t); return; }
            if (!seenNo[t.teacherNo]) { seenNo[t.teacherNo] = true; tplTeachers.push(t); }
        });
        tplTeachers.sort(sortByTeacherNo);

        // 每位教师默认预填 15 行，方便同一教师填写多个年级/班级/学科
        var TEMPLATE_ROWS_PER_TEACHER = 15;
        var rows = [];
        tplTeachers.forEach(function (t) {
            for (var i = 0; i < TEMPLATE_ROWS_PER_TEACHER; i++) {
                rows.push({
                    seq: rows.length + 1,
                    term: term,
                    teacherNo: t.teacherNo || '',
                    teacherName: t.name || '',
                    gradeName: '',
                    className: '',
                    subjectName: '',
                    note: ''
                });
            }
        });

        var head = tplTeachers.length ? '模板已下载' : '模板已下载（名册为空，未预填）';

        if (mode === 'byteacher') {
            var XLSX = ExcelExport.XLSX;
            var wb = XLSX.utils.book_new();
            var uniqueSheetName = makeUniqueSheetNamer();
            var sheetTeachers = tplTeachers.length ? tplTeachers : [{ name: '', teacherNo: '' }];
            sheetTeachers.forEach(function (t) {
                var sheetRows = [];
                for (var i = 0; i < TEMPLATE_ROWS_PER_TEACHER; i++) {
                    sheetRows.push({
                        seq: i + 1,
                        term: term,
                        teacherNo: t.teacherNo || '',
                        teacherName: t.name || '',
                        gradeName: '',
                        className: '',
                        subjectName: '',
                        note: ''
                    });
                }
                var ws = buildCourseSheet(COURSE_XLSX_HEADERS, courseRowsToAoa(sheetRows), courseSheetTitle(term), { template: true });
                XLSX.utils.book_append_sheet(wb, ws, uniqueSheetName(t.name || t.teacherNo || '导入模板'));
            });
            try {
                var wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
                var blob = new Blob([wbout], { type: 'application/octet-stream' });
                var fname = ExcelExport.makeFileName(term, '课程安排模板');
                SJ.FileSaver.save(blob, fname);
            } catch (e) {
                SJ.Utils.alert('模板下载失败：' + (e && e.message ? e.message : e), 'error');
                return;
            }
        } else {
            var fileName = ExcelExport.makeFileName(term, '课程安排模板');
            try {
                var XLSX3 = ExcelExport.XLSX;
                var wb3 = XLSX3.utils.book_new();
                var ws3 = buildCourseSheet(COURSE_XLSX_HEADERS, courseRowsToAoa(rows), courseSheetTitle(term), { template: true });
                XLSX3.utils.book_append_sheet(wb3, ws3, '课程安排导入模板');
                var wbout3 = XLSX3.write(wb3, { bookType: 'xlsx', type: 'array' });
                SJ.FileSaver.save(new Blob([wbout3], { type: 'application/octet-stream' }), fileName);
            } catch (e3) {
                SJ.Utils.alert('模板下载失败：' + (e3 && e3.message ? e3.message : e3), 'error');
                return;
            }
        }

        SJ.Utils.alert(head, 'success');
    });

    // 导入：按「学期 + 教师 + 年级 + 班级 + 学科」判重，已存在的跳过，其余新增
    $content.on('change', '#courseImportFile', function () {
        var file = this.files && this.files[0];
        if (!file) return;
        if (typeof ExcelExport === 'undefined' || typeof ExcelExport.importExcel !== 'function') {
            SJ.Utils.alert('Excel 组件未加载完成，请刷新页面后重试', 'error');
            return;
        }

        var headerMap = {
            '序号': 'seq',
            '学期': 'term', '学年学期': 'term',
            '教师工号': 'teacherNo', '工号': 'teacherNo',
            '教师姓名': 'teacherName', '教师': 'teacherName', '姓名': 'teacherName',
            '年级': 'gradeName', '所属年级': 'gradeName',
            '班级': 'className', '所属班级': 'className',
            '学科': 'subjectName', '科目': 'subjectName',
            '备注': 'note', '课时备注': 'note'
        };

        ExcelExport.importExcel(file, function (err, rows, meta) {
            if (err) { SJ.Utils.alert('导入失败：' + err, 'error'); return; }
            if (!rows || rows.length === 0) { SJ.Utils.alert('Excel 中没有可导入的数据', 'warning'); return; }

            var matched = (meta && meta.matchedKeys) || [];
            if (matched.indexOf('teacherNo') < 0 && matched.indexOf('teacherName') < 0) {
                SJ.Utils.alert('文件缺少「教师工号 / 教师姓名」列，请使用本页「导出Excel」生成的文件作为模板', 'warning');
                return;
            }
            if (matched.indexOf('gradeName') < 0 || matched.indexOf('className') < 0 || matched.indexOf('subjectName') < 0) {
                SJ.Utils.alert('文件缺少「年级 / 班级 / 学科」列，请使用本页「导出Excel」生成的文件作为模板', 'warning');
                return;
            }

            SJ.AdminGuard.requireAuth('导入课程安排', function () {
                var all = SJ.Dao.list(SJ.KEYS.COURSES) || [];
                var subjectList = SJ.Dao.list(SJ.KEYS.SUBJECTS) || [];
                var defaultTerm = currentTerm || SJ.Utils.getCurrentTerm() || SJ.Utils.defaultTerm();
                var ctxCache = {};
                var exists = {};
                all.forEach(function (c) {
                    exists[(c.term || '') + '||' + c.teacherId + '||' + c.gradeId + '||' + c.classId + '||' + c.subjectId] = true;
                });
                var today = SJ.Utils.today();
                var okCount = 0, skipCount = 0, failCount = 0, errMsgs = [];
                var planned = [];      // 校验通过、等待确认后再写入的课程
                var termCounts = {};   // 本次成功导入的各学期条数
                var targetTerm = '';   // 导入后要切换到的学期

                function clean(v) { return v === null || v === undefined ? '' : String(v).replace(/\u3000/g, ' ').trim(); }
                function norm(v) { return clean(v).replace(/\s+/g, ''); }
                // 班级名转数字：兼容「3」「3班」「三班」，统一提取数字 3
                function classNo(v) {
                    var s = norm(v);
                    var cn = { '一': '1', '二': '2', '三': '3', '四': '4', '五': '5', '六': '6', '七': '7', '八': '8', '九': '9', '十': '10' };
                    s = s.replace(/[一二三四五六七八九十]/g, function (ch) { return cn[ch]; });
                    var m = s.match(/(\d+)/);
                    return m ? String(parseInt(m[1], 10)) : '';
                }
                function getCtx(term) {
                    if (!ctxCache[term]) {
                        ctxCache[term] = {
                            teachers: (SJ.Dao.listByTerm(SJ.KEYS.TEACHERS, term) || []).filter(function (t) { return !isNoTeach(t); }),
                            grades: SJ.Dao.listByTerm(SJ.KEYS.GRADES, term) || [],
                            classes: SJ.Dao.listByTerm(SJ.KEYS.CLASSES, term) || []
                        };
                    }
                    return ctxCache[term];
                }

                rows.forEach(function (row) {
                    var rowNum = row.__rowNum || '?';
                    var term = clean(row.term) || defaultTerm;
                    var ctx = getCtx(term);

                    // 教师：优先工号，其次姓名（重名时必须填工号）
                    var tNo = clean(row.teacherNo);
                    var tName = norm(row.teacherName);
                    var teacher = null;
                    if (tNo) {
                        teacher = ctx.teachers.filter(function (x) { return clean(x.teacherNo) === tNo; })[0] || null;
                    }
                    if (!teacher && tName) {
                        var cands = ctx.teachers.filter(function (x) { return norm(x.name) === tName; });
                        if (cands.length > 1) {
                            failCount++;
                            errMsgs.push('第' + rowNum + '行：教师「' + clean(row.teacherName) + '」有多位同名，请填写教师工号');
                            return;
                        }
                        teacher = cands[0] || null;
                    }
                    if (!teacher) {
                        failCount++;
                        errMsgs.push('第' + rowNum + '行：学期「' + term + '」中找不到教师「' + (tNo || clean(row.teacherName)) + '」');
                        return;
                    }

                    // 年级 / 班级：兼容「年级」列留空、班级列写成「一年级1班」的情况
                    var gradeName = norm(row.gradeName);
                    var className = norm(row.className);
                    // 模板预填的空白行（年级/班级/学科均未填写）直接跳过，不计为错误
                    if (!gradeName && !className && !norm(row.subjectName)) return;
                    var grade = null;
                    if (gradeName) {
                        grade = ctx.grades.filter(function (g) { return norm(g.name) === gradeName; })[0] || null;
                    }
                    if (!grade && className) {
                        var gm = className.match(/^(.+?年级)(.+)$/);
                        if (gm) {
                            grade = ctx.grades.filter(function (g) { return norm(g.name) === gm[1]; })[0] || null;
                            if (grade) className = gm[2];
                        }
                    }
                    if (!grade) {
                        failCount++;
                        errMsgs.push('第' + rowNum + '行：找不到年级「' + (clean(row.gradeName) || clean(row.className)) + '」');
                        return;
                    }
                    var gName = norm(grade.name);
                    if (className.indexOf(gName) === 0) className = className.substring(gName.length);

                    // 班级按数字匹配：系统内班级名统一用数字，输入「3」「3班」「三班」都能找到
                    var classNum = classNo(className);
                    var klass = null;
                    if (classNum) {
                        klass = ctx.classes.filter(function (c) { return c.gradeId === grade.id && classNo(c.name) === classNum; })[0] || null;
                    }
                    if (!klass && className) {
                        klass = ctx.classes.filter(function (c) { return c.gradeId === grade.id && norm(c.name) === className; })[0] || null;
                    }
                    if (!klass && className) {
                        klass = ctx.classes.filter(function (c) { return c.gradeId === grade.id && norm(c.name) === className + '班'; })[0] || null;
                    }
                    if (!klass) {
                        failCount++;
                        errMsgs.push('第' + rowNum + '行：年级「' + clean(grade.name) + '」下找不到班级「' + clean(row.className) + '」');
                        return;
                    }

                    // 学科
                    var subjName = norm(row.subjectName);
                    var subject = subjectList.filter(function (s) { return norm(s.name) === subjName; })[0] || null;
                    if (!subject) {
                        failCount++;
                        errMsgs.push('第' + rowNum + '行：找不到学科「' + clean(row.subjectName) + '」，请先到「学科管理」添加');
                        return;
                    }

                    var key = term + '||' + teacher.id + '||' + grade.id + '||' + klass.id + '||' + subject.id;
                    if (exists[key]) { skipCount++; return; }
                    exists[key] = true;

                    planned.push({
                        term: term,
                        teacherId: teacher.id,
                        gradeId: grade.id,
                        classId: klass.id,
                        subjectId: subject.id,
                        note: clean(row.note)
                    });
                    okCount++;
                    termCounts[term] = (termCounts[term] || 0) + 1;
                });

                $('#courseImportFile').val('');

                // 导入前确认：有任何一行校验失败 → 整份文件禁止导入，只能取消
                var summary = '共解析 <b>' + rows.length + '</b> 行：可导入 <b class="num-positive">' + okCount + '</b> 条' +
                    (skipCount > 0 ? '，已存在跳过 <b>' + skipCount + '</b> 条' : '') +
                    (failCount > 0 ? '，<b class="num-negative">' + failCount + '</b> 条有问题' : '');
                SJ.Utils.importConfirm({
                    title: '课程安排导入确认',
                    summary: summary,
                    errors: errMsgs,
                    warnings: (skipCount > 0 && failCount === 0) ? ['有 ' + skipCount + ' 条课程已存在，将自动跳过（不重复新增）'] : [],
                    onConfirm: function () {
                        if (okCount > 0) {
                            planned.forEach(function (p) {
                                all.push({
                                    id: SJ.Utils.genId('CS'),
                                    term: p.term,
                                    teacherId: p.teacherId,
                                    gradeId: p.gradeId,
                                    classId: p.classId,
                                    subjectId: p.subjectId,
                                    note: p.note,
                                    createTime: today
                                });
                            });
                            SJ.Dao.save(SJ.KEYS.COURSES, all);
                            // 自动切换到本次导入数据最多的学期，避免导入后看不到数据
                            Object.keys(termCounts).forEach(function (t) {
                                if (!targetTerm || termCounts[t] > termCounts[targetTerm]) targetTerm = t;
                            });
                            if (targetTerm && targetTerm !== defaultTerm) {
                                if (SJ.Utils.listTerms().indexOf(targetTerm) < 0) SJ.Utils.addTerm(targetTerm);
                                SJ.Utils.setCurrentTerm(targetTerm);
                                if ($('#globalTermSelect').length) $('#globalTermSelect').val(targetTerm);
                            }
                            reloadData();
                            populateFilterSelects();
                            renderCourseTable();
                        }
                        var msg = '导入完成（学期：' + (targetTerm || defaultTerm) + '）：新增 ' + okCount + ' 条';
                        if (skipCount > 0) msg += '，跳过已存在 ' + skipCount + ' 条';
                        if (Object.keys(termCounts).length > 1) {
                            msg += '\n\n注意：本次导入涉及 ' + Object.keys(termCounts).length + ' 个学期，已切换到「' + targetTerm + '」，其余学期请用顶部学期切换查看';
                        }
                        SJ.Utils.alert(msg, okCount > 0 ? 'success' : 'warning');
                    }
                });
            });
        }, headerMap);
    });


    // ========== 新增课程（基于待保存清单批量保存）=========
    var courseModalInstance = null;
    $content.on('click', '#btn-add-course', function () {
        currentTerm = SJ.Utils.getCurrentTerm() || SJ.Utils.defaultTerm();
        populateModalSelects();
        $('#cm-note').val('');
        if (!courseModalInstance) courseModalInstance = new bootstrap.Modal($('#courseModal')[0]);
        courseModalInstance.show();
    });

    $('body').on('click', '#cm-save-btn', function () {
        var term = currentTerm;
        var teacherId = $('#cm-teacher').val();
        var note = $.trim($('#cm-note').val());

        if (!term) { SJ.Utils.alert('请选择学期'); return; }
        if (!teacherId) { SJ.Utils.alert('请选择授课教师'); return; }
        if (pendingList.length === 0) { SJ.Utils.alert('清单为空，请先勾选授课项加入'); return; }


        // 验证清单中所有条目都属同一学期
        for (var i = 0; i < pendingList.length; i++) {
            if (pendingList[i].term !== term) {
                SJ.Utils.alert('清单中存在不属于当前学期的记录，请重新选择学期');
                return;
            }
        }

        var all = SJ.Dao.list(SJ.KEYS.COURSES) || [];
        var added = 0, skipped = 0;
        var today = SJ.Utils.today();

        pendingList.forEach(function (p) {

            // 判重：同一个教师+学期+年级+班级+学科 不允许重复
            var dup = all.findIndex(function (x) {
                return x.term === term && x.teacherId === teacherId &&
                       x.gradeId === p.gradeId && x.classId === p.classId && x.subjectId === p.subjectId;
            });
            if (dup >= 0) { skipped++; return; }
            all.push({
                id: SJ.Utils.genId('CS'),
                term: term,
                teacherId: teacherId,
                gradeId: p.gradeId,
                classId: p.classId,
                subjectId: p.subjectId,
                note: note,
                createTime: today
            });
            added++;
        });

        if (added === 0) {
            SJ.Utils.alert(skipped > 0
                ? '清单中的 ' + skipped + ' 条课程分配记录均已在系统中存在，没有新的记录需要添加'
                : '没有可保存的记录', 'warn');
            return;
        }

        SJ.Dao.save(SJ.KEYS.COURSES, all);
        courseModalInstance.hide();
        var msg = '批量新增完成：成功新增' + added + ' 条课程分配记录';
        if (skipped > 0) msg += '，跳过已存在的' + skipped + ' 条';
        SJ.Utils.alert(msg);
        renderCourseTable();
    });


    // ========== 复选框与删除（批量/单条/整师删除）=========

    // 更新批量删除按钮计数与全选框状态
    function updateBatchCount() {
        var n = $('.row-cb:checked').length;
        var allBox = $('#cb-all')[0];
        if (!allBox) return;
        var total = $('.row-cb').length;
        if (total === 0 || n === 0) allBox.checked = false, allBox.indeterminate = false;
        else if (n === total) allBox.checked = true, allBox.indeterminate = false;
        else allBox.checked = false, allBox.indeterminate = true;
    }


    // 全选反选
    $content.on('change', '#cb-all', function () {
        $('.row-cb').prop('checked', this.checked);
        updateBatchCount();
    });


    // 行复选框
    $content.on('change', '.row-cb', function () {
        updateBatchCount();
    });


    // 批量删除：删除勾选教师的所有代课记录
    $content.on('click', '#btn-batch-del', function () {
        var keys = $('.row-cb:checked').map(function () { return $(this).data('key'); }).get();
        if (keys.length === 0) { SJ.Utils.alert('请先勾选要删除的教师行'); return; }
        SJ.Utils.confirm('确定删除选中的 ' + keys.length + ' 位教师的全部代课记录吗？\n将同步移除课表里这些教师的全部课程。', function () {
            SJ.AdminGuard.requireAuth('批量删除代课记录', function () {
                var all = SJ.Dao.list(SJ.KEYS.COURSES) || [];
                var kept = all.filter(function (c) {
                    var k = (c.term || '') + '||' + (c.teacherId || '');
                    return keys.indexOf(k) < 0;
                });
                var removed = all.length - kept.length;
                SJ.Dao.save(SJ.KEYS.COURSES, kept);
                // 级联清 TIMETABLE：同 (term, teacherId) 集合
                var keySet = {}; keys.forEach(function (k) { keySet[k] = true; });
                var ttAll = SJ.Dao.list(SJ.KEYS.SCHEDULE_TIMETABLE) || [];
                SJ.Dao.save(SJ.KEYS.SCHEDULE_TIMETABLE, ttAll.filter(function (t) {
                    return !keySet[(t.term || '') + '||' + (t.teacherId || '')];
                }));
                renderCourseTable();
                SJ.Utils.alert('已同步删除 ' + removed + ' 条课程安排 + 相关课表条目');
            });
        });
    });

    // 清空本学期全部授课课程安排
    $content.on('click', '#btn-clear-all', function () {
        if (!currentTerm) { SJ.Utils.alert('请先选择学期'); return; }
        var all = SJ.Dao.list(SJ.KEYS.COURSES) || [];
        var matchCount = all.filter(function (c) { return c.term === currentTerm; }).length;
        if (matchCount === 0) { SJ.Utils.alert('本学期暂无课程安排，无需清空'); return; }
        SJ.Utils.confirm('确认清除本学期全部 ' + matchCount + ' 条授课课程安排吗？\n将同步清除本学期的全部课表条目（含班会/劳动等固定课），此操作不可恢复！', function () {
            SJ.AdminGuard.requireAuth('清空课程安排', function () {
                var kept = all.filter(function (c) { return c.term !== currentTerm; });
                SJ.Dao.save(SJ.KEYS.COURSES, kept);
                // 级联清课表 + 冗余课时配置
                var ttAll = SJ.Dao.list(SJ.KEYS.SCHEDULE_TIMETABLE) || [];
                SJ.Dao.save(SJ.KEYS.SCHEDULE_TIMETABLE, ttAll.filter(function (t) { return t.term !== currentTerm; }));
                var hrAll = SJ.Dao.list(SJ.KEYS.SCHEDULE_HOURS) || [];
                SJ.Dao.save(SJ.KEYS.SCHEDULE_HOURS, hrAll.filter(function (h) { return h.term !== currentTerm; }));
                renderCourseTable();
                SJ.Utils.alert('已同步清空课程安排 + 本学期课表', 'success');
            });
        });
    });


    // 单条删除（行内移除）
    $content.on('click', '.btn-del-one', function () {
        var id = $(this).data('id');
        SJ.Utils.confirm('确定删除此条代课记录吗？\n若课表里有该课，将一并移除。', function () {
            SJ.AdminGuard.requireAuth('删除代课记录', function () {
                var all = SJ.Dao.list(SJ.KEYS.COURSES) || [];
                var idx = all.findIndex(function (x) { return x.id === id; });
                if (idx >= 0) {
                    var removed = all[idx];
                    all.splice(idx, 1);
                    SJ.Dao.save(SJ.KEYS.COURSES, all);
                    // 级联清 TIMETABLE：同 term + class + subject + teacher
                    if (removed && removed.term) {
                        var ttAll = SJ.Dao.list(SJ.KEYS.SCHEDULE_TIMETABLE) || [];
                        SJ.Dao.save(SJ.KEYS.SCHEDULE_TIMETABLE, ttAll.filter(function (t) {
                            return !(t.term === removed.term && t.classId === removed.classId &&
                                     t.subjectId === removed.subjectId && t.teacherId === removed.teacherId);
                        }));
                    }
                    renderCourseTable();
                    SJ.Utils.alert('已同步删除课程安排 + 相关课表条目');
                }
            });
        });
    });


    // 删除整师（该教师本学期全部代课）
    $content.on('click', '.btn-del-teacher', function () {
        var term = $(this).data('term');
        var teacherId = $(this).data('teacher-id');
        SJ.Utils.confirm('确定删除该教师本学期的全部代课记录吗？\n将同步移除课表里该教师的全部课程。', function () {
            SJ.AdminGuard.requireAuth('删除教师全部代课', function () {
                var all = SJ.Dao.list(SJ.KEYS.COURSES) || [];
                var kept = all.filter(function (c) {
                    return !(c.term === term && c.teacherId === teacherId);
                });
                var removed = all.length - kept.length;
                SJ.Dao.save(SJ.KEYS.COURSES, kept);
                // 级联清 TIMETABLE：同 term + teacherId
                var ttAll = SJ.Dao.list(SJ.KEYS.SCHEDULE_TIMETABLE) || [];
                SJ.Dao.save(SJ.KEYS.SCHEDULE_TIMETABLE, ttAll.filter(function (t) {
                    return !(t.term === term && t.teacherId === teacherId);
                }));
                renderCourseTable();
                SJ.Utils.alert('已同步删除 ' + removed + ' 条课程安排 + 该教师全部课表');
            });
        });
    });
});
