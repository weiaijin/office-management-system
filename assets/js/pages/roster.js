
SJ.onReady(function () {
    if (!SJ.Auth.guard()) return;
    // 支持左侧导航拆分：?type=teacher → 教职工名册（办公室）；其余默认学生名册（教务处）
    var urlRosterType = new URLSearchParams(location.search).get('type') === 'teacher' ? 'teacher' : 'student';
    var $content = Layout.render(urlRosterType === 'teacher' ? 'rosterTeacher' : 'rosterStudent', {
        title: urlRosterType === 'teacher' ? '教职工名册' : '学生名册',
        breadcrumb: '系统首页 / ' + (urlRosterType === 'teacher' ? '教职工名册' : '学生名册')
    });
    $content.addClass('is-fill');   // 名册页：整页不滚，名册表格内部滚动

    var state = {
        rosterType: urlRosterType,   // student | teacher
        gradeId: '',             // 空=全部
        classId: '',             // 空=全部
        keyword: '',
        position: '',
        status: '',              // 学籍状态筛选：在读/退学/休学/转学/开除
        // 学生列设置
        studentCols: { studentNo:true, name:true, gender:true, nativePlace:true, ethnicity:true, birthday:true, address:true, guardianName:true, guardianPhone:true, enrollDate:true, grade:true, class:true, boarder:true, status:true, remark:true, dropoutNote:true },
        teacherCols: { teacherNo:true, name:true, gender:true, staffCat:true, idCard:true, nativePlace:true, ethnicity:true, education:true, birthday:true, address:true, position:true, department:true, phone:true, hireDate:true, remark:true }
    };

    // 按学期隔离数据：获取当前学期
    var currentTerm = SJ.Utils.getCurrentTerm();

    // ========== 学籍状态口径（新字段 status 优先；老数据按 dropout 兜底推导） ==========
    var MOVE_KEY = SJ.KEYS.STUDENT_MOVEMENTS;
    // 主档状态枚举：在读/退学/休学/转学/开除（复学事件只进流水，回置后主档为在读）
    function studentStatus(s) {
        if (!s) return '在读';
        if (s.status) return s.status;
        return s.dropout ? '退学' : '在读';
    }
    function studentStatusDate(s) { return (s && (s.statusDate || s.dropoutDate)) || ''; }
    // 已离校（退学/开除）：侧边栏/统计口径与原 dropout 一致地排除
    function isLeavingStudent(s) {
        var st = studentStatus(s);
        return st === '退学' || st === '开除' || !!s.dropout;
    }
    function moveOperator() {
        var u = SJ.Auth.currentUser();
        return (u && (u.name || u.username)) || '';
    }
    function getStudentMoves() { return SJ.Dao.list(MOVE_KEY) || []; }
    function hasOpenSuspension(sid) {
        var moves = getStudentMoves().filter(function (m) { return m.studentId === sid; })
            .sort(function (a, b) { return String(a.date || '').localeCompare(String(b.date || '')); });
        var open = false;
        moves.forEach(function (m) {
            if (m.type === '休学') open = true;
            else if (m.type === '复学') open = false;
        });
        return open;
    }

    // 从localStorage恢复列设置
    try {
        var sCols = localStorage.getItem('sj_roster_student_cols');
        var tCols = localStorage.getItem('sj_roster_teacher_cols');
        if (sCols) state.studentCols = Object.assign(state.studentCols, JSON.parse(sCols));
        if (tCols) state.teacherCols = Object.assign(state.teacherCols, JSON.parse(tCols));
    } catch (e) {}

        // ========== 页面骨架 ==========
    $content.html(
        '<div class="roster-layout">' +
          '<section class="roster-main">' +
            '<div class="panel">' +
              '<div class="panel-toolbar">' +
                '<div class="roster-type-tabs">' +
                  '<div class="preview-dropdown" id="dd-grade-class" style="display:none;">' +
                    '<button type="button" class="btn btn-outline-secondary btn-pill btn-preview" id="btn-preview-grade-class">年级/班级预览</button>' +
                    '<div class="dropdown-panel" id="panel-grade-class"></div>' +
                  '</div>' +
                  '<div class="preview-dropdown" id="dd-dept" style="display:none;">' +
                    '<button type="button" class="btn btn-outline-secondary btn-pill btn-preview" id="btn-preview-dept">部门预览</button>' +
                    '<div class="dropdown-panel" id="panel-dept"></div>' +
                  '</div>' +
                '</div>' +
                '<div class="search-box" id="filterBar"></div>' +
                '<div class="btn-group-action">' +
                  '<button class="btn btn-primary btn-sm" id="btn-add" style="display:none;">新增学生</button>' +
                  '<button class="btn btn-outline-secondary btn-sm" id="btn-import" style="display:none;"><i class="bi bi-file-earmark-up"></i> Excel导入</button>' +
                  '<button class="btn btn-outline-primary btn-sm" id="btn-export-excel">导出Excel</button>' +
                  '<button class="btn btn-outline-secondary btn-sm" id="btn-export-roster-only" data-keep="1" title="只导出教职工名册这一张表，不生成个人简历"><i class="bi bi-file-earmark-spreadsheet"></i><span class="btn-lbl"> 只导名册</span></button>' +
                  '<div class="ds-more">' +
                    '<button type="button" class="btn btn-sm btn-outline-secondary ds-more-btn" aria-haspopup="true" aria-expanded="false"><i class="bi bi-three-dots"></i><span>更多</span></button>' +
                    '<div class="ds-menu">' +
                      '<div class="ds-menu-label">其他操作</div>' +
                      '<button type="button" class="ds-menu-item" id="btn-template" style="display:none;"><i class="bi bi-file-earmark-arrow-down"></i><span>下载模版</span></button>' +
                      '<div class="ds-menu-sep"></div>' +
                      '<button type="button" class="ds-menu-item is-danger" id="btn-batch-del" style="display:none;"><i class="bi bi-trash3"></i><span>删除选中</span></button>' +
                      '<button type="button" class="ds-menu-item is-danger" id="btn-clear-all" style="display:none;" title="仅清除当前名册人员名单，成绩/德育/收费等关联数据保留"><i class="bi bi-eraser"></i><span>清除全部</span></button>' +
                    '</div>' +
                  '</div>' +
                  '<select class="form-select form-select-sm" id="export-mode" style="width:auto;' + (state.rosterType === 'teacher' ? 'display:none;' : '') + '" title="导出方式：综合=单个工作表；分工作表=每个班一个sheet">' +
                    '<option value="all">综合</option>' +
                    '<option value="byclass">分工作表</option>' +
                  '</select>' +
                '</div>' +
              '</div>' +
              '<div id="classInfoBar"></div>' +
              '<div class="table-card">' +
                '<table class="data-table" id="rosterTable"></table>' +
              '</div>' +
              '<input type="file" id="importFile" accept=".xlsx,.xls" style="display:none;">' +
            '</div>' +
            '<div class="panel">' +
              '<div class="panel-toolbar"><h5 class="mb-0 panel-title">名册统计</h5><div class="stat-cards-inline" id="statCards"></div></div>' +
              '<div id="statBox"></div>' +
            '</div>' +
          '</section>' +
        '</div>'
    );

// ========== 导出篮浮动面板（独立 body 容器，fixed 定位） ==========
    // 同时容纳学生和教职工勾选项，按 type 区分；列表按当前 rosterType 高亮显示
    var $basketPanel = $(
        '<div class="roster-basket-panel" id="basketPanel">' +
          '<div class="basket-header">' +
            '<span class="title">导出篮（跨类型，可混合学生+教职工）</span>' +
            '<button type="button" class="btn-close-glyph" id="btn-close-basket" title="关闭">×</button>' +
          '</div>' +
          '<div class="basket-body" id="basketBody"></div>' +
          '<div class="basket-footer">' +
            '<span class="basket-stat" id="basketStat">0 项</span>' +
            '<div class="btn-group-basket">' +
              '<button class="btn btn-outline-danger btn-sm" id="btn-basket-clear">清除</button>' +
              '<button class="btn btn-outline-primary btn-sm" id="btn-basket-export-excel">导出Excel</button>' +
              '<button class="btn btn-outline-secondary btn-sm" id="btn-basket-export-txt">导出txt</button>' +
            '</div>' +
          '</div>' +
        '</div>'
    );
    $('body').append($basketPanel);

    // 导出篮数据：[{type:'student'|'teacher', id:'xxx'}]，跨学期保留，使用 localStorage 持久化
    var basket = [];
    try {
        var savedBasket = localStorage.getItem('sj_roster_basket');
        if (savedBasket) basket = JSON.parse(savedBasket) || [];
    } catch (e) { basket = []; }
    function saveBasket() {
        try { localStorage.setItem('sj_roster_basket', JSON.stringify(basket)); } catch (e) {}
    }
    // 当前篮内项总数 & 按类型计数
    function basketCount() { return basket.length; }
    function basketCountByType(type) {
        return basket.filter(function (x) { return x.type === type; }).length;
    }
    // 刷新按钮徽章
    function refreshBasketBadge() {
        var n = basketCount();
        var $badge = $('#basketCount');
        $badge.text(n).toggleClass('empty', n === 0);
    }
    // 渲染导出篮列表（显示所有项，当前类型项标亮）
    function renderBasket() {
        syncRosterActionGuard();
        var $body = $('#basketBody');
        var $stat = $('#basketStat');
        if (!basket.length) {
            $body.html('<div class="basket-empty">导出篮为空。<br>请勾选学生/教职工后点击「加入导出篮」</div>');
            $stat.text('0 项');
            return;
        }
        // 取当前学期学生/教职工字典，用于显示姓名/年级班级/部门
        var students = SJ.Dao.listByTerm(SJ.KEYS.STUDENTS, currentTerm);
        var teachers = SJ.Dao.listByTerm(SJ.KEYS.TEACHERS, currentTerm);
        var grades = SJ.Dao.listByTerm(SJ.KEYS.GRADES, currentTerm);
        var classes = SJ.Dao.listByTerm(SJ.KEYS.CLASSES, currentTerm);
        var gm = {}, cm = {};
        grades.forEach(function (g) { gm[g.id] = g.name; });
        classes.forEach(function (c) { cm[c.id] = c.name; });
        var stuMap = {}, tchMap = {};
        students.forEach(function (s) { stuMap[s.id] = s; });
        teachers.forEach(function (t) { tchMap[t.id] = t; });

        var html = '';
        basket.forEach(function (item, idx) {
            var name = '(已删除)', meta = '';
            if (item.type === 'student') {
                var s = stuMap[item.id];
                if (s) {
                    name = s.name || '(无名)';
                    meta = (gm[s.gradeId] || '-') + ' / ' + (cm[s.classId] || '-') +
                        (s.gender ? ' / ' + s.gender : '') +
                        (studentStatus(s) !== '在读' ? ' / ' + studentStatus(s) : '');
                } else {
                    name = '(已删除学生)';
                    meta = '当前学期未找到该学生记录';
                }
            } else {
                var t = tchMap[item.id];
                if (t) {
                    name = t.name || '(无名)';
                    meta = [t.department, t.position, t.jobTitle].filter(function (x) { return x; }).join(' / ') +
                        (t.gender ? ' / ' + t.gender : '') +
                        (t.resign ? ' / 离职' : '');
                } else {
                    name = '(已删除教职工)';
                    meta = '当前学期未找到该教职工记录';
                }
            }
            var typeTag = item.type === 'student'
                ? '<span class="type-tag">学生</span>'
                : '<span class="type-tag teacher">教职工</span>';
            html += '<div class="basket-item">' +
                '<span class="idx">' + (idx + 1) + '</span>' +
                typeTag +
                '<span class="name">' + SJ.Utils.escape(name) + '</span>' +
                '<span class="meta">' + SJ.Utils.escape(meta) + '</span>' +
                '<button class="btn-remove" data-idx="' + idx + '" title="移除">×</button>' +
                '</div>';
        });
        $body.html(html);
        var stuCnt = basketCountByType('student');
        var tchCnt = basketCountByType('teacher');
        var parts = ['共 ' + basket.length + ' 项'];
        if (stuCnt) parts.push('学生 ' + stuCnt);
        if (tchCnt) parts.push('教职工 ' + tchCnt);
        $stat.text(parts.join('  '));
    }
    refreshBasketBadge();

    // ========== 预览按钮可见性同步 ==========
    function syncPreviewVisibility() {
        if (state.rosterType === 'student') {
            $('#dd-grade-class').show();
            $('#dd-dept').hide();
        } else {
            $('#dd-grade-class').hide();
            $('#dd-dept').show();
        }
    }

    // ========== 切换/关闭下拉面板 ==========
    function toggleDropdown(panelId, btnId) {
        var $panel = $('#' + panelId);
        var $btn = $('#' + btnId);
        var isOpen = $panel.hasClass('show');
        $('.dropdown-panel').removeClass('show');
        $('.btn-preview').removeClass('active');
        if (!isOpen) {
            $panel.addClass('show');
            $btn.addClass('active');
        }
    }
    $content.on('click', '#btn-preview-grade-class', function (e) { e.stopPropagation(); toggleDropdown('panel-grade-class', 'btn-preview-grade-class'); });
    $content.on('click', '#btn-preview-dept',         function (e) { e.stopPropagation(); toggleDropdown('panel-dept', 'btn-preview-dept'); });
    // 点击外部关闭
    $(document).on('click', function (e) {
        if (!$(e.target).closest('.preview-dropdown').length) {
            $('.dropdown-panel').removeClass('show');
            $('.btn-preview').removeClass('active');
        }
    });
    // 统计分布明细：默认收起，点开在统计条上方浮出明细层（同学杂费管理），不撑高底部条
    $content.on('click', '.dist-toggle', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var $body = $(this).siblings('.dist-body');
        var open = $body.hasClass('show');
        $body.toggleClass('show', !open);
        $(this).find('.dist-arrow').text(open ? '▸ 展开明细' : '▾ 收起明细');
    });
    $(document).on('click', function (e) {
        if ($(e.target).closest('.dist-wrap').length) return;
        $('#statBox .dist-body').removeClass('show');
        $('#statBox .dist-toggle .dist-arrow').text('▸ 展开明细');
    });

    // ========== 渲染下拉面板（取代原来的左侧 aside） ==========
    function renderSide() {
        if (state.rosterType === 'student') {
            // --- 面板1：年级/班级预览 ---
            var grades = SJ.Dao.listByTerm(SJ.KEYS.GRADES, currentTerm) || [];
            var classes = SJ.Dao.listByTerm(SJ.KEYS.CLASSES, currentTerm) || [];
            var students = (SJ.Dao.listByTerm(SJ.KEYS.STUDENTS, currentTerm) || []).filter(function (s) { return !isLeavingStudent(s); });
            // 只显示名册中确实有学生的年级/班级
            var _usedGids = {}, _usedCids = {};
            students.forEach(function (s) {
                if (s.gradeId) _usedGids[s.gradeId] = true;
                if (s.classId) _usedCids[s.classId] = true;
            });
            grades = grades.filter(function (g) { return _usedGids[g.id]; });
            classes = classes.filter(function (c) { return _usedCids[c.id]; });
            // 统计口径：总人数 / 男 / 女（已排除退学学生）
            var gcCount = function (list) {
                var boys = 0, girls = 0;
                list.forEach(function (s) { if (s.gender === '男') boys++; else if (s.gender === '女') girls++; });
                return '<span class="count gc-count" title="总 / 男 / 女">' +
                    '<span class="gc-i">总<b>' + list.length + '</b></span>' +
                    '<span class="gc-i">男<b>' + boys + '</b></span>' +
                    '<span class="gc-i">女<b>' + girls + '</b></span>' +
                    '</span>';
            };
            var gcHtml = '<h6>按年级/班级浏览</h6><ul class="dropdown-tree">';
            gcHtml += '<li class="' + (!state.gradeId && !state.classId ? 'active' : '') + '" data-grade="" data-class=""><span>全部学生</span>' + gcCount(students) + '</li>';
            grades.forEach(function (g) {
                var subClasses = classes.filter(function (c) { return c.gradeId === g.id; });
                gcHtml += '<li class="grade-level ' + (state.gradeId === g.id && !state.classId ? 'active' : '') + '" data-grade="' + g.id + '" data-class=""><span>' + SJ.Utils.escape(g.name) + '</span>' + gcCount(students.filter(function (s) { return s.gradeId === g.id; })) + '</li>';
                subClasses.forEach(function (c) {
                    gcHtml += '<li class="class-level ' + (state.classId === c.id ? 'active' : '') + '" data-grade="' + g.id + '" data-class="' + c.id + '"><span>' + SJ.Utils.escape(c.name) + '</span>' + gcCount(students.filter(function (s) { return s.classId === c.id; })) + '</li>';
                });
            });
            gcHtml += '</ul>';
            $('#panel-grade-class').html(gcHtml);

        } else {
            // --- 教职工：面板1：部门预览 ---
            var teachers = SJ.Dao.listByTerm(SJ.KEYS.TEACHERS, currentTerm);
            var depts = {};
            teachers.forEach(function (t) {
                var d = t.department || '未分配部门';
                if (!depts[d]) depts[d] = 0;
                depts[d]++;
            });
            var dHtml = '<h6>按部门浏览</h6><ul class="dropdown-tree">';
            dHtml += '<li class="' + (!state.keyword ? 'active' : '') + '" data-dept=""><span>全体教职工</span><span class="count">' + teachers.length + '</span></li>';
            // 学校部门级别顺序（校长室 → 行政科室 → 后勤服务），未列出的排最后
            var DEPT_RANK = ['校长', '主管', '办公室', '教务', '政教', '体育', '总务', '财务', '图书', '厨房', '食堂', '超市', '后勤'];
            var deptRank = function (name) {
                for (var i = 0; i < DEPT_RANK.length; i++) {
                    if (name.indexOf(DEPT_RANK[i]) !== -1) return i;
                }
                return DEPT_RANK.length;
            };
            Object.keys(depts).sort(function (a, b) {
                // 按学校部门级别排序，同级别按名称排序
                return (deptRank(a) - deptRank(b)) || a.localeCompare(b, 'zh');
            }).forEach(function (d) {
                dHtml += '<li class="class-level ' + (state.keyword === d ? 'active' : '') + '" data-dept="' + SJ.Utils.escape(d) + '"><span>' + SJ.Utils.escape(d) + '</span><span class="count">' + depts[d] + '</span></li>';
            });
            dHtml += '</ul>';
            $('#panel-dept').html(dHtml);
        }
    }

    // ========== 点击下拉面板项 ==========
    $content.on('click', '.dropdown-panel li', function () {
        state.gradeId = $(this).data('grade') || '';
        state.classId = $(this).data('class') || '';
        if ($(this).data('position') !== undefined) {
            state.position = $(this).data('position');
        }
        if ($(this).data('dept') !== undefined) {
            state.keyword = $(this).data('dept');
            var $input = $('#filterBar input[type="text"]');
            if ($input.length) $input.val(state.keyword);
        }
        // 选中后关闭下拉面板
        $('.dropdown-panel').removeClass('show');
        $('.btn-preview').removeClass('active');
        renderAll();
    });

    // ========== 顶部筛选栏 ==========
    function renderFilterBar() {
        if (state.rosterType === 'student') {
            $('#btn-import').show();
            $('#btn-template').show();
            $('#btn-export-roster-only').show().find('.btn-lbl').text(' 只导名册');   // 学生：只导名册（不带学生详情）
            $('#btn-add').show().text('+ 新增学生');
            $('#btn-batch-del').show();
            $('#btn-clear-all').show();
            var classes = SJ.Dao.listByTerm(SJ.KEYS.CLASSES, currentTerm);
            var gradesFb = SJ.Dao.listByTerm(SJ.KEYS.GRADES, currentTerm) || [];
            var fbGradeName = {}, fbGradeOrder = {};
            gradesFb.forEach(function (g, gi) { fbGradeName[g.id] = g.name || ''; fbGradeOrder[g.id] = gi; });
            // 班级下拉显示「年级+班级」，并按年级顺序、班级名排序
            var fbClasses = classes.filter(function (c) { return !state.gradeId || c.gradeId === state.gradeId; })
                .slice().sort(function (a, b) {
                    var ga = (fbGradeOrder[a.gradeId] == null ? 999 : fbGradeOrder[a.gradeId]);
                    var gb = (fbGradeOrder[b.gradeId] == null ? 999 : fbGradeOrder[b.gradeId]);
                    if (ga !== gb) return ga - gb;
                    return String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hans-CN', { numeric: true });
                });
            var positions = (SJ.Dao.list(SJ.KEYS.POSITIONS) || []).filter(function (p) { return !p.type || p.type === 'student' || p.type === 'all'; });
            var html = '' +
                '<div class="d-flex flex-nowrap gap-2 align-items-center">' +
                  '<div>' +
                    '<select class="form-select form-select-sm" id="filter-class" style="width:auto;min-width:var(--ds-col-w-90);max-width:var(--ds-col-w-180);">' +
                      '<option value="">全部班级</option>' +
                      fbClasses
                          .map(function (c) {
                              var _gn = fbGradeName[c.gradeId] || '';
                              var _lbl = _gn + (c.name || '');
                              return '<option value="' + c.id + '"' + (state.classId === c.id ? ' selected' : '') + '>' + SJ.Utils.escape(_lbl) + '</option>';
                          }).join('') +
                    '</select>' +
                  '</div>' +
                  '<div>' +
                    '<select class="form-select form-select-sm" id="filter-position" style="width:auto;min-width:var(--ds-col-w-90);max-width:var(--ds-col-w-180);">' +
                      '<option value="">全部职务</option>' +
                      positions.map(function (p) { return '<option value="' + SJ.Utils.escape(p.name) + '"' + (state.position === p.name ? ' selected' : '') + '>' + SJ.Utils.escape(p.name) + '</option>'; }).join('') +
                    '</select>' +
                  '</div>' +
                  '<div>' +
                    '<select class="form-select form-select-sm" id="filter-status" style="width:auto;min-width:var(--ds-col-w-90);max-width:var(--ds-col-w-160);" title="按学籍状态筛选">' +
                      '<option value="">全部状态</option>' +
                      ['在读', '退学', '休学', '转学', '开除'].map(function (st) {
                        return '<option value="' + st + '"' + (state.status === st ? ' selected' : '') + '>' + st + '</option>';
                      }).join('') +
                    '</select>' +
                  '</div>' +
                  '<input type="text" class="form-control form-control-sm" placeholder="姓名/学籍号…" id="filter-kw" style="flex:1 1 120px;min-width:100px;max-width:var(--ds-pop-w-sm);" value="' + SJ.Utils.escape(state.keyword) + '">' +
                '</div>';
            $('#filterBar').html(html);
        } else {
            $('#btn-import').show();
            $('#btn-template').show();
            $('#btn-export-roster-only').show();            $('#btn-add').show().text('+ 新增教职工');
            $('#btn-batch-del').show();
            $('#btn-clear-all').show();
            var positions = (SJ.Dao.list(SJ.KEYS.POSITIONS) || []).filter(function (p) { return !p.type || p.type === 'teacher' || p.type === 'all'; });
            var html = '' +
                '<div class="d-flex flex-nowrap gap-2 align-items-center">' +
                  '<div>' +
                    '<select class="form-select form-select-sm" id="filter-position" style="width:auto;min-width:var(--ds-col-w-90);max-width:var(--ds-col-w-180);">' +
                      '<option value="">全部职务</option>' +
                      positions.map(function (p) { return '<option value="' + SJ.Utils.escape(p.name) + '"' + (state.position === p.name ? ' selected' : '') + '>' + SJ.Utils.escape(p.name) + '</option>'; }).join('') +
                    '</select>' +
                  '</div>' +
                  '<input type="text" class="form-control form-control-sm" placeholder="姓名/工号…" id="filter-kw" style="flex:1 1 120px;min-width:100px;max-width:var(--ds-pop-w-sm);" value="' + SJ.Utils.escape(state.keyword) + '">' +
                '</div>';
            $('#filterBar').html(html);
        }
    }
    $content.on('change', '#filter-class', function () { state.classId = $(this).val(); renderTableAndStat(); });
    $content.on('change', '#filter-position', function () { state.position = $(this).val(); renderSide(); renderTableAndStat(); });
    $content.on('change', '#filter-status', function () { state.status = $(this).val(); renderTableAndStat(); });
    $content.on('click', '#btn-search', function () {
        state.keyword = $.trim($('#filter-kw').val());
        renderTableAndStat();
    });
    // 边输入边筛选（与主系统一致）：无需点「搜索」，160ms 去抖避免逐字重渲染
    var kwTimer = null;
    $content.on('input', '#filter-kw', function () {
        var v = $.trim($(this).val());
        clearTimeout(kwTimer);
        kwTimer = setTimeout(function () { state.keyword = v; renderTableAndStat(); }, 160);
    });

    // ========== 筛选数据 ==========
    function getFiltered() {
        // 多关键词综合搜索（空格/逗号分隔，AND 逻辑：每个关键词都必须在某字段命中）
        var kws = state.keyword ? state.keyword.toLowerCase().split(/[\s，,；;]+/).filter(function (x) { return x; }) : [];
        var result;
        var origIdxMap = {};
        if (state.rosterType === 'student') {
            var students = SJ.Dao.listByTerm(SJ.KEYS.STUDENTS, currentTerm);
            students.forEach(function (s, i) { origIdxMap[s.id] = i; });
            var gradeMap = {}, classMap = {};
            (SJ.Dao.listByTerm(SJ.KEYS.GRADES, currentTerm) || []).forEach(function (g) { gradeMap[g.id] = g.name || ''; });
            (SJ.Dao.listByTerm(SJ.KEYS.CLASSES, currentTerm) || []).forEach(function (c) { classMap[c.id] = c.name || ''; });
            result = students.filter(function (s) {
                var okGrade = !state.gradeId || s.gradeId === state.gradeId;
                var okClass = !state.classId || s.classId === state.classId;
                var okPos = !state.position || (s.position || '') === state.position;
                var okStatus = !state.status || studentStatus(s) === state.status;
                if (!okGrade || !okClass || !okPos || !okStatus) return false;
                if (!kws.length) return true;
                var boarderText = s.boarder === '1' ? '住校' : (s.boarder === '0' ? '走读' : (s.boarder === '2' ? '胶农' : (s.boarder === '3' ? '走读+胶农' : (s.boarder === '4' ? '住校+胶农' : ''))));
                var remarkText = ((s.remark || '') + (SJ.MoveNote.text(s) ? ' ' + SJ.MoveNote.text(s) : '') + ' ' + studentStatus(s)).toLowerCase();
                return kws.every(function (kw) {
                    return (s.studentNo || '').toLowerCase().indexOf(kw) >= 0 ||
                        (s.name || '').toLowerCase().indexOf(kw) >= 0 ||
                        (s.gender || '').toLowerCase().indexOf(kw) >= 0 ||
                        (s.guardianName || '').toLowerCase().indexOf(kw) >= 0 ||
                        (s.guardianPhone || '').indexOf(kw) >= 0 ||
                        (s.address || '').toLowerCase().indexOf(kw) >= 0 ||
                        (s.nativePlace || '').toLowerCase().indexOf(kw) >= 0 ||
                        (s.ethnicity || '').toLowerCase().indexOf(kw) >= 0 ||
                        (s.birthday || '').toLowerCase().indexOf(kw) >= 0 ||
                        (s.enrollDate || '').toLowerCase().indexOf(kw) >= 0 ||
                        (gradeMap[s.gradeId] || '').toLowerCase().indexOf(kw) >= 0 ||
                        (classMap[s.classId] || '').toLowerCase().indexOf(kw) >= 0 ||
                        boarderText.toLowerCase().indexOf(kw) >= 0 ||
                        remarkText.indexOf(kw) >= 0 ||
                        (s.position || '').toLowerCase().indexOf(kw) >= 0;
                });
            });
        } else {
            var teachers = SJ.Dao.listByTerm(SJ.KEYS.TEACHERS, currentTerm);
            teachers.forEach(function (t, i) { origIdxMap[t.id] = i; });
            result = teachers.filter(function (t) {
                var okPos = !state.position ||
                    (t.jobTitle || '') === state.position ||
                    (t.position || '') === state.position;
                if (!okPos) return false;
                if (!kws.length) return true;
                var resignText = t.resign ? '离职' : '';
                return kws.every(function (kw) {
                    return (t.teacherNo || '').toLowerCase().indexOf(kw) >= 0 ||
                        (t.name || '').toLowerCase().indexOf(kw) >= 0 ||
                        (t.idCard || '').toLowerCase().indexOf(kw) >= 0 ||
                        (t.gender || '').toLowerCase().indexOf(kw) >= 0 ||
                        (t.nativePlace || '').toLowerCase().indexOf(kw) >= 0 ||
                        (t.ethnicity || '').toLowerCase().indexOf(kw) >= 0 ||
                        (t.birthday || '').indexOf(kw) >= 0 ||
                        (t.address || '').toLowerCase().indexOf(kw) >= 0 ||
                        (t.department || '').toLowerCase().indexOf(kw) >= 0 ||
                        (t.position || '').toLowerCase().indexOf(kw) >= 0 ||
                        (t.jobTitle || '').toLowerCase().indexOf(kw) >= 0 ||
                        (t.phone || '').indexOf(kw) >= 0 ||
                        (t.phone2 || '').indexOf(kw) >= 0 ||
                        resignText.indexOf(kw) >= 0;
                });
            });
        }
        if (state.rosterType === 'teacher') {
            // 教职工名册：学校领导 → 中文老师 → 缅文老师 → 佤文老师 → 后勤，同类按工号
            result.sort(SJ.Utils.compareStaff);
        } else {
            // 学生名册：按增加/导入顺序排序（createTime 升序：旧的在前、新的在后），不按学籍号或年级排
            result.sort(function (a, b) {
                var ta = getSortTime(a), tb = getSortTime(b);
                if (ta !== tb) return ta - tb;
                // createTime 相同/缺失时，按原始数组顺序（≈添加/导入顺序），不按学籍号/工号
                var ia = origIdxMap[a.id] != null ? origIdxMap[a.id] : 0;
                var ib = origIdxMap[b.id] != null ? origIdxMap[b.id] : 0;
                return ia - ib;
            });
        }
        return result;
    }
    // 学杂费管理「中途退宿」数据：studentId -> 退宿日期（仅当前学期）。
    // 名册备注栏据此外显「退宿」，导出时写入备注末尾，导入时识别并回写收费记录。
    function getDormExitMap() {
        var map = {};
        (SJ.Dao.list(SJ.KEYS.FEES) || []).forEach(function (f) {
            if (f && f.term === currentTerm && f.studentId && f.dormExitDate) {
                map[f.studentId] = f.dormExitDate;
            }
        });
        return map;
    }
    // 导入登记退宿：有收费记录则补 dormExitDate（不覆盖已有日期也不重算金额，金额由学杂费管理页统一结算）；
    // 无收费记录则按最简结构建一条，供学杂费管理页加载时补齐类型/金额并完成结算。
    function applyDormExitFlags(list) {
        list = (list || []).filter(function (x) { return x && x.studentId; });
        if (!list.length) return;
        var all = SJ.Dao.list(SJ.KEYS.FEES) || [];
        var changed = false;
        list.forEach(function (item) {
            var rec = all.filter(function (f) { return f.term === currentTerm && f.studentId === item.studentId; })[0];
            var date = item.date || SJ.Utils.today();
            if (!rec) {
                all.push({
                    id: 'fee_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                    term: currentTerm,
                    studentId: item.studentId,
                    items: {},
                    type: '',
                    remark: '',
                    dormExitDate: date,
                    createdAt: new Date().toISOString()
                });
                changed = true;
            } else if (!rec.dormExitDate) {
                rec.dormExitDate = date;
                rec.updatedAt = new Date().toISOString();
                changed = true;
            }
        });
        if (changed) SJ.Dao.save(SJ.KEYS.FEES, all);
    }

    // 将 YYYY-MM-DD 格式化为中文日期格式（如 2019年10月21日） [WRITE-TEST]
    function pad2(n) { return n < 10 ? '0' + n : '' + n; }
    function formatDateCN(dateStr) {
        if (!dateStr) return '-';
        var str = String(dateStr).trim();
        // 已经是中文格式则直接返回（同时对月/日补零到2位）
        var cnMatch = str.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日?$/);
        if (cnMatch) return cnMatch[1] + '年' + pad2(parseInt(cnMatch[2], 10)) + '月' + pad2(parseInt(cnMatch[3], 10)) + '日';
        var match = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
        if (match) {
            return match[1] + '年' + pad2(parseInt(match[2], 10)) + '月' + pad2(parseInt(match[3], 10)) + '日';
        }
        return str;
    }

    // 兼容 createTime 为数字时间戳 / 日期字符串 / 缺失的情况，统一转为可比较的毫秒数
    function getSortTime(x) {
        var ct = x.createTime;
        if (!ct) return 0;
        if (typeof ct === 'number') return ct;
        var t = new Date(ct).getTime();
        return isNaN(t) ? 0 : t;
    }

    // ========== 渲染表格 ==========
    /**
     * 从自动备份中恢复当前学期缺失的班级记录
     * 场景：旧版本导入名册时 SJ.Dao.save(SJ.KEYS.CLASSES, classes) 覆盖了
     *   其他学期的班级，导致历史学期的学生 classId 指向已丢失的班级，显示为 '-'。
     * 做法：扫描自动备份（最多5份，最新在前），按 classId 找回缺失的班级记录，
     *   补回 CLASSES 存储（term 设为当前查看学期），保证班级信息重新显示。
     * 若学生记录中存有 className 字段，则改用 SJ.ensureClassesFromStudents 兜底。
     */
    function recoverMissingClasses(term) {
        if (!term) return;
        try {
            var classes = SJ.Dao.listByTerm(SJ.KEYS.CLASSES, term);
            var classIdSet = {};
            classes.forEach(function (c) { if (c.id) classIdSet[c.id] = true; });
            var students = SJ.Dao.listByTerm(SJ.KEYS.STUDENTS, term);
            var missingIds = {};
            students.forEach(function (s) {
                if (s.classId && !classIdSet[s.classId]) missingIds[s.classId] = true;
            });
            if (Object.keys(missingIds).length === 0) return;

            // 优先调用系统工具：从学生记录中存的 className 反推班级（若有的话）
            if (typeof SJ.ensureClassesFromStudents === 'function') {
                SJ.ensureClassesFromStudents(term);
            }

            // 再扫自动备份按 classId 精确找回缺失班级
            classes = SJ.Dao.listByTerm(SJ.KEYS.CLASSES, term);
            classes.forEach(function (c) { if (c.id) classIdSet[c.id] = true; });
            missingIds = {};
            students.forEach(function (s) {
                if (s.classId && !classIdSet[s.classId]) missingIds[s.classId] = true;
            });
            if (Object.keys(missingIds).length === 0) return;

            var backups = SJ.Store.getJSON('sj_auto_backup') || [];
            var recovered = {};
            for (var i = 0; i < backups.length; i++) {
                var bkClasses = backups[i] && backups[i].CLASSES;
                if (!bkClasses || !bkClasses.length) continue;
                bkClasses.forEach(function (c) {
                    if (c && c.id && missingIds[c.id] && !recovered[c.id]) {
                        recovered[c.id] = c;
                    }
                });
                if (Object.keys(recovered).length === Object.keys(missingIds).length) break;
            }
            if (Object.keys(recovered).length === 0) return;

            var allClasses = SJ.Dao.list(SJ.KEYS.CLASSES);
            var alreadyExists = {};
            allClasses.forEach(function (c) { if (c.id) alreadyExists[c.id] = true; });
            var added = 0;
            Object.keys(recovered).forEach(function (id) {
                if (alreadyExists[id]) return;
                var c = recovered[id];
                c.term = term; // 确保学期与当前查看学期一致
                allClasses.push(c);
                added++;
            });
            if (added > 0) {
                SJ.Dao.save(SJ.KEYS.CLASSES, allClasses);
            }
        } catch (e) {
            console.warn('[roster] 恢复缺失班级失败:', e);
        }
    }

    // 空数据守卫：名册/导出篮无数据时禁用相应导出、清除（模板始终可用）
    function syncRosterActionGuard(rows) {
        rows = rows || getFiltered();
        var rosterKey = state.rosterType === 'student' ? SJ.KEYS.STUDENTS : SJ.KEYS.TEACHERS;
        var termRoster = SJ.Dao.listByTerm(rosterKey, currentTerm) || [];
        // 名册导出按当前筛选结果判断；名册整体为空时禁用「清除」
        SJ.Utils.emptyActionGuard(rows.length === 0, ['#btn-export-excel', '#btn-export-roster-only'], []);
        SJ.Utils.emptyActionGuard(termRoster.length === 0, [], ['#btn-clear-all']);
        // 导出篮为空（或名册整体无数据）时禁用篮内导出；篮本身为空时禁用篮清空
        SJ.Utils.emptyActionGuard(basket.length === 0 || termRoster.length === 0,
            ['#btn-basket-export-excel', '#btn-basket-export-txt'],
            basket.length === 0 ? ['#btn-basket-clear'] : []);
    }

    // 名册「类型」文字为空的修补：收费记录里有明确类型就补回（撤销退学后常见），只在首次渲染跑一次
    var _typeHealDone = false;
    function healStudentTypeTextFromFees() {
        if (_typeHealDone) return;
        _typeHealDone = true;
        var fees = feeListAll();
        if (!fees.length) return;
        var bySid = {}, typeMap = {};
        fees.forEach(function (f) { if (f && f.term === currentTerm && f.studentId && f.type) bySid[f.studentId] = f.type; });
        (SJ.Utils.FEE_TYPES || []).forEach(function (t) { typeMap[t.key] = t.label; });
        var list = SJ.Dao.list(SJ.KEYS.STUDENTS) || [];
        var changed = false;
        list.forEach(function (st) {
            if (!st || $.trim(st.remark || '')) return;
            var tk = bySid[st.id];
            if (!tk || tk === 'unknown' || !typeMap[tk] || typeMap[tk] === '未分类') return;
            st.remark = typeMap[tk];
            if (!st.boarder) st.boarder = typeMap[tk].indexOf('住校') >= 0 ? '1' : '0';
            changed = true;
        });
        if (changed) SJ.Dao.save(SJ.KEYS.STUDENTS, list);
    }

    function renderTableAndStat() {
        healStudentTypeTextFromFees();
        var rows = getFiltered();
        var html = '';
        if (state.rosterType === 'student') {
            recoverMissingClasses(currentTerm);
            var grades = SJ.Dao.listByTerm(SJ.KEYS.GRADES, currentTerm), classes = SJ.Dao.listByTerm(SJ.KEYS.CLASSES, currentTerm);
            var gradeMap = {}, classMap = {};
            grades.forEach(function (g) { gradeMap[g.id] = g.name; });
            classes.forEach(function (c) { classMap[c.id] = c.name; });
            var dormExitMap = getDormExitMap();
            // 班级信息条：选中具体班级时显示年级/班级/班主任（班主任在「班主任管理」页统一维护）
            var classInfoHtml = '';
            if (state.classId) {
                var curClass = classes.filter(function (c) { return c.id === state.classId; })[0];
                if (curClass) {
                    var curGradeName = gradeMap[curClass.gradeId] || '';
                    var curHeadTeacher = curClass.headTeacher || '未设置';
                    classInfoHtml = '<div class="class-info-bar">' +
                        '<span><b>年级：</b>' + SJ.Utils.escape(curGradeName) + '</span>' +
                        '<span><b>班级：</b>' + SJ.Utils.escape(curClass.name) + '</span>' +
                        '<span><b>班主任：</b>' + SJ.Utils.escape(curHeadTeacher) + '</span>' +
                    '</div>';
                }
            }
            $('#classInfoBar').html(classInfoHtml);
            var cols = [
                { key: 'check',        label: '<input type="checkbox" id="checkAll" class="form-check-input">', fixed: true, always: true, isHtml: true },
                { key: 'index',       label: '序号',   fixed: true,  always: true },
                { key: 'studentNo',   label: '学籍号' },
                { key: 'name',        label: '姓名',   always: true },
                { key: 'gender',      label: '性别' },
                { key: 'nativePlace', label: '籍贯' },
                { key: 'ethnicity',   label: '民族' },
                { key: 'birthday',    label: '出生日期' },
                { key: 'address',     label: '家庭地址' },
                { key: 'guardianName',label: '监护人' },
                { key: 'guardianPhone', label: '联系电话' },
                { key: 'enrollDate',  label: '入学时间' },
                { key: 'grade',       label: '年级' },
                { key: 'class',       label: '班级' },
                { key: 'boarder',     label: '住宿情况' },
                { key: 'status',      label: '学籍状态' },
                { key: 'remark',      label: '类型' },
                { key: 'dropoutNote', label: '备注' },
                { key: 'action',      label: '操作', fixed: true, always: true }
            ];
            html += '<thead><tr>';
            cols.forEach(function (c) {
                if (!c.always && !state.studentCols[c.key]) return;
                html += '<th data-col="' + c.key + '">' + c.label + '</th>';
            });
            html += '</tr></thead><tbody>';
            if (rows.length === 0) {
                html += '<tr><td colspan="' + cols.filter(function (c) { return c.always || state.studentCols[c.key]; }).length + '" class="empty-tip">暂无符合条件的学生</td></tr>';
            } else {
                rows.forEach(function (s, idx) {
                    html += '<tr>';
                    cols.forEach(function (c) {
                        if (!c.always && !state.studentCols[c.key]) return;
                        var v = '';
                        switch (c.key) {
                            case 'check':   v = '<input type="checkbox" class="row-check form-check-input" data-id="' + s.id + '">'; break;
                            case 'index':   v = idx + 1; break;
                            case 'name':    v = '<a class="name-link" href="javascript:void(0)" data-id="' + s.id + '">' + SJ.Utils.escape(s.name) + '</a>'; break;
                            case 'grade':   v = SJ.Utils.escape(gradeMap[s.gradeId] || '-'); break;
                            case 'class':   v = SJ.Utils.escape(classMap[s.classId] || '-'); break;
                            case 'boarder': v = s.boarder === '1' ? '住校' : (s.boarder === '0' ? '走读' : (s.boarder === '2' ? '胶农' : (s.boarder === '3' ? '走读+胶农' : (s.boarder === '4' ? '住校+胶农' : '-')))); break;
                            case 'status': {
                                var stTxt = studentStatus(s);
                                var stDate = studentStatusDate(s);
                                var stCls = ({ '在读': 'tag-reading', '退学': 'tag-dropout', '休学': 'tag-suspend', '转学': 'tag-transfer', '开除': 'tag-expel' })[stTxt] || 'tag-reading';
                                v = '<span class="roster-status-tag ' + stCls + '" title="' + (stDate ? '状态日期：' + SJ.Utils.escape(stDate) : '') + '">' + SJ.Utils.escape(stTxt) + '</span>';
                                break;
                            }
                            case 'remark':  v = SJ.Utils.escape(studentTypeText(s)) || '-'; break;
                            case 'dropoutNote':
                                // 备注列：手工备注（position）+ 最近一次学籍异动（跟随异动流水）+ 退宿标记
                                v = (s.position ? SJ.Utils.escape(s.position) : '') +
                                    (SJ.MoveNote.html(s) ? (s.position ? ' ' : '') + SJ.MoveNote.html(s) : '') +
                                    (dormExitMap[s.id] ? ((s.position || SJ.MoveNote.html(s)) ? ' ' : '') + '<span class="roster-status-tag tag-dorm" title="退宿日期：' + SJ.Utils.escape(dormExitMap[s.id]) + '">退宿</span>' : '');
                                break;
                            case 'birthday':
                            case 'enrollDate':
                                v = formatDateCN(s[c.key]);
                                break;
                            case 'action':  v = '<button class="btn btn-outline-primary btn-sm btn-roster-edit" data-id="' + s.id + '">编辑</button> <button class="btn btn-outline-secondary btn-sm btn-roster-move" data-id="' + s.id + '" title="办理退学/休学/转学/复学/开除学籍">异动</button>'; break;
                            default:        v = SJ.Utils.escape(s[c.key] || '');
                        }
                        html += '<td data-col="' + c.key + '">' + v + '</td>';
                    });
                    html += '</tr>';
                });
            }
            html += '</tbody>';
            $('#rosterTable').html(html);
            // 统计
            var total = rows.length, boys = 0, girls = 0;
            rows.forEach(function (s) { if (s.gender === '男') boys++; else if (s.gender === '女') girls++; });
            // 按班级统计，同时记录总人数和男女
            var byClass = {};
            rows.forEach(function (s) {
                var className = classMap[s.classId] || '未分班';
                var gradeName = gradeMap[s.gradeId] || '未分班';
                var key = gradeName + '|' + className;
                if (!byClass[key]) byClass[key] = { grade: gradeName, cls: className, total: 0, boys: 0, girls: 0 };
                byClass[key].total++;
                if (s.gender === '男') byClass[key].boys++;
                else if (s.gender === '女') byClass[key].girls++;
            });
            var classKeys = Object.keys(byClass).sort(function (a, b) {
                var ga = byClass[a], gb = byClass[b];
                var go = (SJ.Utils.gradeOrderByName(ga.grade) || 99) - (SJ.Utils.gradeOrderByName(gb.grade) || 99);
                if (go !== 0) return go;
                return SJ.Utils.sortByClassName(ga.cls, gb.cls);
            });
            var cardsHtml =
                '<div class="stat-card"><div class="stat-label">总人数</div><div class="stat-value text-primary">' + total + '</div></div>' +
                '<div class="stat-card"><div class="stat-label">男生</div><div class="stat-value">' + boys + '</div></div>' +
                '<div class="stat-card"><div class="stat-label">女生</div><div class="stat-value">' + girls + '</div></div>' +
                '<div class="stat-card"><div class="stat-label">涉及班级数</div><div class="stat-value text-success">' + classKeys.length + '</div></div>';
            $('#statCards').html(cardsHtml);
            var statHtml = '<div class="mt-2 dist-wrap">' +
                '<a href="javascript:;" class="dist-toggle" style="font-size:12.5px;color:inherit;text-decoration:none;opacity:.85;">' +
                '<b>按班级分布：</b>共 ' + classKeys.length + ' 个班 · ' + total + ' 人　<span class="dist-arrow">▸ 展开明细</span></a>' +
                '<div class="dist-body">' +
                classKeys.map(function (k) {
                    var info = byClass[k];
                    return '<span class="dist-item"><span>' + info.grade + ' ' + info.cls + '</span><b>' + info.total + ' 人</b><span class="dist-sub">男' + info.boys + ' / 女' + info.girls + '</span></span>';
                }).join('') +
                '</div></div>';
            $('#statBox').html(statHtml);
        } else {
            var cols = [
                { key: 'check',      label: '<input type="checkbox" id="checkAll" class="form-check-input">', fixed: true, always: true, isHtml: true },
                { key: 'index',      label: '序号',  always: true },
                { key: 'teacherNo',  label: '工号' },
                { key: 'name',       label: '姓名',  always: true },
                { key: 'gender',     label: '性别' },
                { key: 'idCard',     label: '身份证号' },
                { key: 'nativePlace',label: '籍贯' },
                { key: 'ethnicity',  label: '民族' },
                { key: 'education',  label: '学历' },
                { key: 'birthday',   label: '出生日期' },
                { key: 'address',    label: '家庭住址' },
                { key: 'position',   label: '职务' },
                { key: 'department', label: '部门' },
                { key: 'staffCat',   label: '任教类别' },
                { key: 'phone',      label: '联系电话' },
                { key: 'hireDate',   label: '入职日期' },
                { key: 'remark',     label: '备注' },
                { key: 'action',     label: '操作', always: true }
            ];
            html += '<thead><tr>';
            cols.forEach(function (c) {
                if (!c.always && !state.teacherCols[c.key]) return;
                html += '<th data-col="' + c.key + '">' + c.label + '</th>';
            });
            html += '</tr></thead><tbody>';
            if (rows.length === 0) {
                html += '<tr><td colspan="' + cols.filter(function (c) { return c.always || state.teacherCols[c.key]; }).length + '" class="empty-tip">暂无符合条件的教职工</td></tr>';
            } else {
                rows.forEach(function (t, idx) {
                    html += '<tr>';
                    cols.forEach(function (c) {
                        if (!c.always && !state.teacherCols[c.key]) return;
                        var v = '';
                        switch (c.key) {
                            case 'check':  v = '<input type="checkbox" class="row-check form-check-input" data-id="' + t.id + '">'; break;
                            case 'index':  v = idx + 1; break;
                            case 'name':   v = '<a class="name-link" href="javascript:void(0)" data-id="' + t.id + '" data-person="teacher">' + SJ.Utils.escape(t.name) + '</a>'; break;
                            case 'action': v = '<button class="btn btn-outline-primary btn-sm btn-roster-edit" data-id="' + t.id + '" data-person="teacher">编辑</button>'; break;
                            case 'remark':
                                v = (t.resign ? '<span class="roster-status-tag tag-resign" title="离职日期：' + SJ.Utils.escape(t.resignDate || '') + '">离职</span>' : '') +
                                    (t.remark ? '<div class="text-muted">' + SJ.Utils.escape(t.remark) + '</div>' : '');
                                break;
                            case 'position':
                                v = SJ.Utils.escape([t.position, t.jobTitle].filter(function(x){return x;}).join('、') || '-');
                                break;
                            case 'staffCat':
                                v = SJ.Utils.escape(SJ.Utils.staffCatName(t));
                                break;
                            case 'phone':
                                v = SJ.Utils.escape([t.phone, t.phone2].filter(function(x){return x;}).join(' / '));
                                break;
                            case 'birthday':
                            case 'hireDate':
                                v = formatDateCN(t[c.key]);
                                break;
                            default:       v = SJ.Utils.escape(t[c.key] || '');
                        }
                        html += '<td data-col="' + c.key + '">' + v + '</td>';
                    });
                    html += '</tr>';
                });
            }
            html += '</tbody>';
            $('#rosterTable').html(html);
            var byDept = {}, byJob = {};
            rows.forEach(function (t) {
                var d = t.department || '未分配';
                var j = [t.position, t.jobTitle].filter(function(x){return x;}).join('、') || '无';
                byDept[d] = (byDept[d] || 0) + 1;
                byJob[j] = (byJob[j] || 0) + 1;
            });
            var cardsHtml =
                '<div class="stat-card"><div class="stat-label">教职工总数</div><div class="stat-value text-primary">' + rows.length + '</div></div>' +
                '<div class="stat-card"><div class="stat-label">部门数</div><div class="stat-value text-success">' + Object.keys(byDept).length + '</div></div>' +
                '<div class="stat-card"><div class="stat-label">职务数</div><div class="stat-value text-info">' + Object.keys(byJob).length + '</div></div>';
            $('#statCards').html(cardsHtml);
            var deptItems = Object.keys(byDept).map(function (d) { return '<span class="dist-item"><span>' + d + '</span><b>' + byDept[d] + ' 人</b></span>'; }).join('');
            var jobItems = Object.keys(byJob).map(function (j) { return '<span class="dist-item"><span>' + j + '</span><b>' + byJob[j] + ' 人</b></span>'; }).join('');
            var statHtml = '<div class="mt-2 dist-wrap">' +
                '<a href="javascript:;" class="dist-toggle" style="font-size:12.5px;color:inherit;text-decoration:none;opacity:.85;">' +
                '<b>按部门/职务分布：</b>共 ' + Object.keys(byDept).length + ' 个部门 · ' + Object.keys(byJob).length + ' 类职务 · ' + rows.length + ' 人　<span class="dist-arrow">▸ 展开明细</span></a>' +
                '<div class="dist-body">' +
                '<div class="dist-group"><b class="dist-group-title">按部门</b>' + deptItems + '</div>' +
                '<div class="dist-group"><b class="dist-group-title">按职务</b>' + jobItems + '</div>' +
                '</div></div>';
            $('#statBox').html(statHtml);
        }
        syncRosterActionGuard(rows);
    }

    // 编辑（直接在名册页面内打开编辑弹窗）
    $('#rosterTable').on('click', '.btn-roster-edit', function () {
        var id = $(this).data('id');
        var person = $(this).data('person');
        if (person === 'teacher') openTeacherEditModal(id);
        else openStudentEditModal(id);
    });

    // ========== 学籍异动办理（退学/休学/转学/复学/开除学籍） ==========
    function findStudent(id) {
        return (SJ.Dao.list(SJ.KEYS.STUDENTS) || []).filter(function (x) { return String(x.id) === String(id); })[0] || null;
    }
    function moveTypeRequiresApproval(t) { return t === '退学' || t === '开除学籍' || t === '转学'; }
    function syncMoveForm() {
        var t = $('#mv-type').val();
        var needAppr = moveTypeRequiresApproval(t);
        $('#mv-approver-label').html('审批人' + (needAppr ? ' <span class="text-danger">*</span>' : ''));
        $('#mv-approveDate-label').html('审批日期' + (needAppr ? ' <span class="text-danger">*</span>' : ''));
        var isSusp = t === '休学', isResume = t === '复学';
        $('#mv-return-row').toggle(isSusp || isResume);
        $('#mv-return-label').text(isResume ? '返校日期' : '预计返校日期');
    }
    function openMoveModal(id) {
        var s = findStudent(id);
        if (!s) { SJ.Utils.alert('未找到该学生'); return; }
        $('#mv-id').val(s.id);
        $('#mv-info').text((s.name || '') + '（学籍号 ' + (s.studentNo || '—') + '）当前状态：' + studentStatus(s));
        $('#mv-type').val('退学');
        $('#mv-date').val(SJ.Utils.today());
        $('#mv-reason').val('家庭原因');
        $('#mv-returnDate').val('');
        $('#mv-operator').val(moveOperator());
        $('#mv-approver').val('');
        $('#mv-approveDate').val('');
        $('#mv-docId').val('');
        $('#mv-remark').val('');
        syncMoveForm();
        new bootstrap.Modal(document.getElementById('moveModal')).show();
    }
    $(document).on('change', '#mv-type', syncMoveForm);
    $(document).on('click', '.btn-roster-move', function () {
        var id = $(this).data('id');
        SJ.AdminGuard.requireAuth('办理学籍异动', function () { openMoveModal(id); });
    });
    $(document).on('click', '#mv-ok', function () {
        var sid = $('#mv-id').val();
        var s = findStudent(sid);
        if (!s) { SJ.Utils.alert('未找到该学生'); return; }
        var type = $.trim($('#mv-type').val());
        var date = $.trim($('#mv-date').val());
        var reason = $.trim($('#mv-reason').val());
        var returnDate = $.trim($('#mv-returnDate').val());
        var approver = $.trim($('#mv-approver').val());
        var approveDate = $.trim($('#mv-approveDate').val());
        var operator = $.trim($('#mv-operator').val());
        var docId = $.trim($('#mv-docId').val());
        var remark = $.trim($('#mv-remark').val());
        if (!date) { SJ.Utils.alert('请选择异动日期'); return; }
        if (!reason) { SJ.Utils.alert('请选择异动原因'); return; }
        if (moveTypeRequiresApproval(type)) {
            if (!approver) { SJ.Utils.alert(type + '必须填写审批人'); return; }
            if (!approveDate) { SJ.Utils.alert(type + '必须填写审批日期'); return; }
        }
        if (type === '休学') {
            if (!returnDate) { SJ.Utils.alert('休学必须填写预计返校日期'); return; }
            if (hasOpenSuspension(sid)) { SJ.Utils.alert('该学生已有一条未闭环的休学记录，请先办理复学'); return; }
        }
        if (type === '复学' && !returnDate) { SJ.Utils.alert('复学必须填写返校日期'); return; }
        // 1) 写学籍异动流水
        var moves = getStudentMoves();
        moves.push({
            id: SJ.Utils.genId('SM'), term: currentTerm, studentId: sid,
            name: s.name || '', studentNo: s.studentNo || '',
            type: type, date: date, reason: reason, returnDate: returnDate,
            operator: operator, approver: approver, approveDate: approveDate,
            docId: docId, remark: remark, createdAt: Date.now()
        });
        SJ.Dao.save(MOVE_KEY, moves);
        // 2) 同步主档状态（保留 dropout/dropoutDate 兼容）
        var patch = { statusDate: date };
        if (type === '退学') { patch.status = '退学'; patch.dropout = true; patch.dropoutDate = date; }
        else if (type === '休学') { patch.status = '休学'; }
        else if (type === '转学') { patch.status = '转学'; }
        else if (type === '复学') { patch.status = '在读'; patch.dropout = false; patch.dropoutDate = ''; patch.returnDate = returnDate; }
        else if (type === '开除学籍') { patch.status = '开除'; patch.dropout = true; patch.dropoutDate = date; }
        SJ.Dao.patch(SJ.KEYS.STUDENTS, sid, patch);
        bootstrap.Modal.getInstance(document.getElementById('moveModal')).hide();
        SJ.Utils.alert('已保存「' + type + '」异动', 'success');
        renderSide(); renderTableAndStat();
    });

    // ====== 班级/班主任编辑已移至「班主任管理」页面统一维护 ======

    // 详情：教职工 / 学生 都整页打开（与独立详情页一致，不再用弹窗）
    // ========== 退宿（与学杂费共用同一份收费记录，编辑弹窗里登记，和退学一个位置） ==========
    function feeListAll() { return SJ.Dao.list(SJ.KEYS.FEES) || []; }
    function feeSaveAll(list) {
        SJ.Dao.save(SJ.KEYS.FEES, list);
        try { localStorage.setItem(SJ.KEYS.FEES, JSON.stringify(list)); } catch (e) {}
    }
    function feeRecOf(sid, list) {
        return (list || feeListAll()).filter(function (f) { return f.term === currentTerm && f.studentId === sid; })[0] || null;
    }
    // 保存时同步学杂费：有日期=登记退宿；日期为空=撤销退宿（撤掉退费流水、恢复住校费应收）
    function syncDormExitForStudent(sid, exitDate) {
        var list = feeListAll();
        var rec = feeRecOf(sid, list);
        if (!exitDate) {
            if (!rec || !rec.dormExitDate) return;
            var refunded = 0;
            if (Array.isArray(rec.payments)) {
                rec.payments.forEach(function (p) {
                    if (p && p.kind === 'dorm_refund') refunded += Math.max(0, -(Number(p.amount) || 0));
                });
                rec.payments = rec.payments.filter(function (p) { return !(p && p.kind === 'dorm_refund'); });
            }
            var snap = rec.dormSettle || {};
            rec.items = rec.items || {};
            if (snap.snapshot && snap.snapshot.items) {
                // 有结算前快照：应收/已缴整体回到退宿登记前的数
                rec.items = JSON.parse(JSON.stringify(snap.snapshot.items));
                if (snap.snapshot.type) rec.type = snap.snapshot.type;
                if (snap.snapshot.remark !== undefined) rec.remark = snap.snapshot.remark;
            } else if (rec.items.zhuxiao) {
                if (snap.originAmount !== undefined && snap.originAmount !== null) rec.items.zhuxiao.amount = Number(snap.originAmount) || 0;
                if (refunded) rec.items.zhuxiao.paid = Math.round(((Number(rec.items.zhuxiao.paid) || 0) + refunded) * 100) / 100;
            }
            delete rec.dormExitDate;
            delete rec.dormSettle;
            rec.manualSettle = false;
            rec.updatedAt = new Date().toISOString();
            feeSaveAll(list);
            return;
        }
        var stu = (SJ.Dao.list(SJ.KEYS.STUDENTS) || []).filter(function (x) { return x.id === sid; })[0];
        var boarderType = (SJ.Utils.rosterTypeKeyOf && stu) ? SJ.Utils.rosterTypeKeyOf(stu) : '';
        if (!rec) {
            rec = {
                id: 'fee_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                term: currentTerm, studentId: sid, items: {}, type: boarderType || '',
                remark: '', createdAt: new Date().toISOString()
            };
            list.push(rec);
        }
        rec.dormExitDate = exitDate;
        rec.dormSettle = rec.dormSettle || {};
        rec.dormSettle.date = exitDate;
        rec.dormSettle.fromRoster = true;
        rec.manualSettle = false;   // 金额交给学杂费页按住宿月数统一折算，避免两处各算一套
        rec.updatedAt = new Date().toISOString();
        feeSaveAll(list);
    }

    function setDormDateEnabled(on) {
        var $hid = $('#f-s-dormExitDate');
        $hid.prop('disabled', !on);
        $hid.closest('.sj-dp-wrap').find('.sj-dp-input').prop('disabled', !on);
        if (!on) $hid.val('');
    }

    $('#rosterTable').on('click', '.name-link', function () {
        var id = $(this).data('id');
        var page = $(this).data('person') === 'teacher' ? 'teacher-detail.html' : 'student-detail.html';
        location.href = page + '?id=' + encodeURIComponent(id);
    });

    // ========== 打印预览（A4） ==========
    $('#btn-print-preview').on('click', function () {
        var rows = getFiltered();
        var today = new Date();
        var dateStr = today.getFullYear() + '年' + (today.getMonth() + 1) + '月' + today.getDate() + '日';
        var title, tableHtml, headerHtml, footerHtml;
        var grades = SJ.Dao.listByTerm(SJ.KEYS.GRADES, currentTerm), classes = SJ.Dao.listByTerm(SJ.KEYS.CLASSES, currentTerm);
        var gm = {}, cm = {};
        grades.forEach(function (g) { gm[g.id] = g.name; });
        classes.forEach(function (c) { cm[c.id] = c.name; });
        var dormExitMap = getDormExitMap();

        // 从当前学期提取学年（如 "2024-2025第一学期" -> "2024—2025"）
        var academicYear = '';
        if (currentTerm) {
            var yearMatch = currentTerm.match(/^(\d{4}-\d{4})/);
            if (yearMatch) academicYear = yearMatch[1].replace('-', '—');
        }
        var rosterTitle = (state.rosterType === 'student' ? '学生' : '教职工') + '名册';
        var fullTitle = academicYear ? (academicYear + ' 学年' + rosterTitle) : rosterTitle;

        // 文件头（Logo在左，标题在右，分割线在下方）
        headerHtml =
            '<div style="margin-bottom:16px;">' +
              '<div style="display:flex;align-items:center;gap:30px;margin-bottom:10px;">' +
                '<img src="../tupian/wenjiantou.png" alt="文件头" style="max-width:var(--ds-col-w-280);height:auto;">' +
                '<div style="flex:1;text-align:center;">' +
                  '<h1 style="font-size:28px;color:#d32f2f;margin:0;font-weight:bold;">' + fullTitle + '</h1>' +
                '</div>' +
              '</div>' +
              '<div style="border-top:3px solid #d32f2f;width:100%;"></div>' +
            '</div>';

        if (state.rosterType === 'student') {
            title = '学生名册';


            // 统计片段（打印统计口径与 Excel 导出共用 SJ.Utils.computeStudentRosterStats）
            function statSpan(label, g) {
                // 固定 1/3 宽：屏幕预览（内联样式）与打印（@media print 同名规则）均保证每行 3 项
                return '<span style="width:33.3%;">' + label + '：<b>' + g.total + '</b> 名（男 <b>' + g.male + '</b>　女 <b>' + g.female + '</b>）</span>';
            }
            // 一个完整统计块：合计 + 学杂费管理 13 类收费类型 + 退学学生；每行 3 项
            function rosterStatBlock(stuList) {
                var rs = SJ.Utils.computeStudentRosterStats(stuList);
                // 合计按「现有学生」口径（总人数 − 退学学生），与 Excel 导出一致
                var dr = rs.dropout || { total: 0, male: 0, female: 0 };
                var html = '<div class="roster-stats roster-stats-detail" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;">' +
                    '<span style="width:33.3%;">招生：<b>' + rs.all.total + '</b> 人（男' + rs.all.male + ' 女' + rs.all.female + '），在校：<b>' + (rs.all.total - dr.total) + '</b> 人（男' + (rs.all.male - dr.male) + ' 女' + (rs.all.female - dr.female) + '）</span>';
                (SJ.Utils.FEE_TYPES || []).forEach(function (t) {
                    if (t.key === 'unknown') return;
                    // 显示名去掉"（免收）"后缀、收紧点号两侧空格，避免一行放不下
                    html += statSpan(t.label.replace(/（.*?）/g, '').replace(/\s*·\s*/g, '·'), rs.feeTypes[t.key]);
                });
                if (rs.feeTypes.unknown && rs.feeTypes.unknown.total > 0) html += statSpan('未分类', rs.feeTypes.unknown);
                html += statSpan('退学学生', rs.dropout) + '</div>';
                return html;
            }

            // 表头行（固定）—— 与页面表格列一致（不含"操作"列）
            var tableHeadOpen = '<thead><tr>' +
                '<th>序号</th><th>学籍号</th><th>姓名</th><th>性别</th>' +
                '<th>籍贯</th><th>民族</th><th>出生日期</th>' +
                '<th>家庭地址</th><th>监护人</th>' +
                '<th>联系电话</th><th>入学时间</th><th>年级</th><th>班级</th><th>住宿情况</th><th>类型</th><th>备注</th>' +
                '</tr></thead>';
            var tableHeadOnly = '<tr>' +
                '<th>序号</th><th>学籍号</th><th>姓名</th><th>性别</th>' +
                '<th>籍贯</th><th>民族</th><th>出生日期</th>' +
                '<th>家庭地址</th><th>监护人</th>' +
                '<th>联系电话</th><th>入学时间</th><th>年级</th><th>班级</th><th>住宿情况</th><th>类型</th><th>备注</th>' +
                '</tr>';

            if (state.classId) {
                // === 选定具体班级：单组显示 ===
                var classInfo = cm[state.classId] || '';
                var classObj = classes.filter(function (c) { return c.id === state.classId; })[0];
                var gradeName = classObj ? (gm[classObj.gradeId] || '') : '';
                var headTeacher = classObj ? (classObj.headTeacher || '未设置') : '未设置';
                headerHtml +=
                    '<div style="display:flex;gap:40px;margin-bottom:12px;font-size:14px;">' +
                      '<span>年级：' + gradeName + '</span>' +
                      '<span>班级：' + classInfo + '</span>' +
                      '<span>班主任：' + headTeacher + '</span>' +
                    '</div>';

                tableHtml = '<table class="roster-print-table">' + tableHeadOpen + '<tbody>';
                if (rows.length === 0) {
                    tableHtml += '<tr><td colspan="16" style="text-align:center;color:#999;padding:40px;">暂无数据</td></tr>';
                } else {
                    rows.forEach(function (s, idx) {
                        var gName = gm[s.gradeId] || '';
                        var cName = cm[s.classId] || '';
                        tableHtml += '<tr>' +
                            '<td>' + (idx + 1) + '</td>' +
                            '<td>' + SJ.Utils.escape(s.studentNo || '') + '</td>' +
                            '<td>' + SJ.Utils.escape(s.name) + '</td>' +
                            '<td>' + SJ.Utils.escape(s.gender || '-') + '</td>' +
                            '<td>' + SJ.Utils.escape(s.nativePlace || '-') + '</td>' +
                            '<td>' + SJ.Utils.escape(s.ethnicity || '-') + '</td>' +
                            '<td>' + SJ.Utils.escape(s.birthday || '-') + '</td>' +
                            '<td>' + SJ.Utils.escape(s.address || '-') + '</td>' +
                            '<td>' + SJ.Utils.escape(s.guardianName || '-') + '</td>' +
                            '<td>' + SJ.Utils.escape(s.guardianPhone || '-') + '</td>' +
                            '<td>' + SJ.Utils.escape(s.enrollDate || '-') + '</td>' +
                            '<td>' + SJ.Utils.escape(gName) + '</td>' +
                            '<td>' + SJ.Utils.escape(cName) + '</td>' +
                            '<td>' + (s.boarder === '1' || s.boarder === '4' ? '住校' : (s.boarder === '0' || s.boarder === '3' ? '走读' : '-')) + '</td>' +
                            '<td>' + (studentTypeText(s) ? SJ.Utils.escape(studentTypeText(s)) : '-') + '</td>' +
                            '<td>' + ([SJ.MoveNote.text(s), dormExitMap[s.id] ? '退宿' : ''].filter(function (x) { return x; }).join(' ')) + '</td>' +
                        '</tr>';
                    });
                }
                tableHtml += '</tbody></table>';

            } else {
                // === 全部 或 某年级：按班级分组显示 ===

                // 按班级分组
                var grouped = {};
                rows.forEach(function (s) {
                    var cid = s.classId || 'nogroup';
                    if (!grouped[cid]) grouped[cid] = [];
                    grouped[cid].push(s);
                });

                // 获取班级排序：按规范年级顺序（幼儿园→学前班→一年级→…→九年级），同年级按班级号数字排序
                var classIdOrder = Object.keys(grouped);
                classIdOrder.sort(function (a, b) {
                    var ca = classes.filter(function (c) { return c.id === a; })[0];
                    var cb = classes.filter(function (c) { return c.id === b; })[0];

                    // 通过年级名称取统一排序键（禁止解析 gradeId：默认ID为 G时间戳_序号_随机数，末段是随机数）
                    var gaName = ca ? (gm[ca.gradeId] || '') : '';
                    var gbName = cb ? (gm[cb.gradeId] || '') : '';
                    var ga = ca ? SJ.Utils.gradeOrderByName(gaName) : 999;
                    var gb = cb ? SJ.Utils.gradeOrderByName(gbName) : 999;
                    if (ga !== gb) return ga - gb;
                    // 同属自定义年级（排序键均为99）时，按年级名称兜底排序
                    if (ga === 99 && gaName !== gbName) return gaName.localeCompare(gbName, 'zh-CN');

                    // 同年级按班级名称中的数字排序
                    function classNum(name) {
                        var m = (name || '').match(/(\d+)/);
                        return m ? parseInt(m[1], 10) : 0;
                    }
                    var na = ca ? ca.name : '';
                    var nb = cb ? cb.name : '';
                    var naNum = classNum(na);
                    var nbNum = classNum(nb);
                    if (naNum !== nbNum) return naNum - nbNum;
                    return na.localeCompare(nb, 'zh-CN');
                });

                tableHtml = '';
                var globalIdx = 0;
                // 分组模式（全部学生 / 某年级全部班级）：每个班级表格列完后追加该班小计，末尾再显示全校/全年级合计；
                // 单班级模式走上面的单组分支，末尾统计即该班，不在此重复
                classIdOrder.forEach(function (cid) {
                    var groupStudents = grouped[cid];
                    var cObj = classes.filter(function (c) { return c.id === cid; })[0];
                    var gName = cObj ? (gm[cObj.gradeId] || '') : '';
                    var cName = cObj ? cObj.name : '未分配班级';
                    var hTeacher = cObj ? (cObj.headTeacher || '未设置') : '未设置';

                    tableHtml += '<div style="display:flex;gap:40px;margin-bottom:8px;font-size:14px;">' +
                        '<span>年级：' + gName + '</span>' +
                        '<span>班级：' + cName + '</span>' +
                        '<span>班主任：' + hTeacher + '</span>' +
                    '</div>';

                    tableHtml += '<table class="roster-print-table" style="margin-bottom:16px;">' +
                        '<thead>' + tableHeadOnly + '</thead><tbody>';

                    groupStudents.forEach(function (s) {
                        globalIdx++;
                        tableHtml += '<tr>' +
                            '<td>' + globalIdx + '</td>' +
                            '<td>' + SJ.Utils.escape(s.studentNo || '') + '</td>' +
                            '<td>' + SJ.Utils.escape(s.name) + '</td>' +
                            '<td>' + SJ.Utils.escape(s.gender || '-') + '</td>' +
                            '<td>' + SJ.Utils.escape(s.nativePlace || '-') + '</td>' +
                            '<td>' + SJ.Utils.escape(s.ethnicity || '-') + '</td>' +
                            '<td>' + formatDateCN(s.birthday) + '</td>' +
                            '<td>' + SJ.Utils.escape(s.address || '-') + '</td>' +
                            '<td>' + SJ.Utils.escape(s.guardianName || '-') + '</td>' +
                            '<td>' + SJ.Utils.escape(s.guardianPhone || '-') + '</td>' +
                            '<td>' + formatDateCN(s.enrollDate) + '</td>' +
                            '<td>' + SJ.Utils.escape(gName) + '</td>' +
                            '<td>' + SJ.Utils.escape(cName) + '</td>' +
                            '<td>' + (s.boarder === '1' || s.boarder === '4' ? '住校' : (s.boarder === '0' || s.boarder === '3' ? '走读' : '-')) + '</td>' +
                            '<td>' + (studentTypeText(s) ? SJ.Utils.escape(studentTypeText(s)) : '-') + '</td>' +
                            '<td>' + ([SJ.MoveNote.text(s), dormExitMap[s.id] ? '退宿' : ''].filter(function (x) { return x; }).join(' ')) + '</td>' +
                        '</tr>';
                    });
                    tableHtml += '</tbody></table>';

                    // 该班表格下方追加班级小计
                    var subtotalName = (gName ? gName + ' ' : '') + (cid === 'nogroup' ? '未分配班级' : cName);
                    tableHtml += '<div class="roster-class-subtotal" style="margin:2px 0 18px;page-break-inside:avoid;break-inside:avoid;">' +
                        '<div class="roster-class-subtotal-title" style="font-weight:bold;color:#1f5f99;font-size:13px;margin-bottom:4px;">' + SJ.Utils.escape(subtotalName) + '小计</div>' +
                        rosterStatBlock(groupStudents) +
                    '</div>';
                });

                if (classIdOrder.length === 0) {
                    tableHtml = '<table class="roster-print-table"><thead><tr>' +
                        '<th>序号</th><th>学籍号</th><th>姓名</th><th>性别</th>' +
                        '<th>籍贯</th><th>民族</th><th>出生日期</th>' +
                        '<th>家庭地址</th><th>监护人</th>' +
                        '<th>联系电话</th><th>入学时间</th><th>年级</th><th>班级</th><th>住宿情况</th><th>类型</th><th>备注</th>' +
                        '</tr></thead><tbody>' +
                        '<tr><td colspan="16" style="text-align:center;color:#999;padding:40px;">暂无数据</td></tr>' +
                        '</tbody></table>';
                }
            }

            // 统计与落款（统一加 class：roster-footer / roster-stats / roster-signoff
            //                 —— @media print 中用 class 强 !important 兜底 flex 布局与字号，
            //                 避免被全局 style.css / display:revert 误覆盖）
            // 学生名册统计：合计 + 学杂费管理 13 类收费类型 + 退学学生（每行 3 项）；
            // 统计口径与 Excel 导出共用 SJ.Utils.computeStudentRosterStats，必须保持一致
            // 末尾统计标题：全部模式=全校合计；单年级筛选=该年级合计；单班级不加标题
            var scopeTitle = !state.classId && !state.gradeId ? '全校合计' : (state.gradeId ? SJ.Utils.escape(gm[state.gradeId] || '') + '合计' : '');
            footerHtml =
                '<div class="roster-footer" style="margin-top:16px;font-size:13px;border-top:2px solid #d32f2f;padding-top:10px;">' +
                  (scopeTitle ? '<div style="font-weight:bold;color:#d32f2f;font-size:14px;margin-bottom:6px;">' + scopeTitle + '</div>' : '') +
                  rosterStatBlock(rows) +
                  // 落款：右对齐两行（榮玲康胶队中小学 + 日期）
                  '<div class="roster-signoff" style="display:flex;flex-direction:column;align-items:flex-end;row-gap:4px;">' +
                    '<span><b>' + SJ.Utils.escape(SJ.SCHOOL.nameCN) + '</b></span>' +
                    '<span>' + dateStr + '</span>' +
                  '</div>' +
                '</div>';
        } else {
            title = '教职工名册';
            headerHtml +=
                '<div style="display:flex;gap:40px;margin-bottom:12px;font-size:14px;">' +
                  '<span>部门：' + SJ.Utils.escape(SJ.SCHOOL.nameCN) + '</span>' +
                '</div>';
            tableHtml = '<table class="roster-print-table"><thead><tr>' +
                '<th>序号</th><th>工号</th><th>姓名</th><th>性别</th><th>身份证号</th>' +
                '<th>籍贯</th><th>民族</th><th>学历</th><th>出生日期</th><th>家庭住址</th>' +
                '<th>职务</th><th>部门</th><th>任教类别</th><th>联系电话</th>' +
                '<th>入职日期</th><th>备注</th>' +
                '</tr></thead><tbody>';
            if (rows.length === 0) {
                tableHtml += '<tr><td colspan="16" style="text-align:center;color:#999;">暂无数据</td></tr>';
            } else {
                rows.forEach(function (t, idx) {
                    var mergedPos = [t.position, t.jobTitle].filter(function(v){return v;}).join('、') || '-';
                    var tRemarkParts = [];
                    if (t.resign) tRemarkParts.push('离职');
                    if (t.remark) tRemarkParts.push(t.remark);
                    var tRemarkText = tRemarkParts.length ? tRemarkParts.join('；') : '-';
                    tableHtml += '<tr>' +
                        '<td>' + (idx + 1) + '</td>' +
                        '<td>' + SJ.Utils.escape(t.teacherNo) + '</td>' +
                        '<td>' + SJ.Utils.escape(t.name) + '</td>' +
                        '<td>' + SJ.Utils.escape(t.gender || '-') + '</td>' +
                        '<td>' + SJ.Utils.escape(t.idCard || '-') + '</td>' +
                        '<td>' + SJ.Utils.escape(t.nativePlace || '-') + '</td>' +
                        '<td>' + SJ.Utils.escape(t.ethnicity || '-') + '</td>' +
                        '<td>' + SJ.Utils.escape(t.education || '-') + '</td>' +
                        '<td>' + SJ.Utils.escape(formatDateCN(t.birthday)) + '</td>' +
                        '<td>' + SJ.Utils.escape(t.address || '-') + '</td>' +
                        '<td>' + SJ.Utils.escape(mergedPos) + '</td>' +
                        '<td>' + SJ.Utils.escape(t.department || '-') + '</td>' +
                        '<td>' + SJ.Utils.escape(SJ.Utils.staffCatName(t)) + '</td>' +
                        '<td>' + SJ.Utils.escape([t.phone, t.phone2].filter(function(x){return x;}).join(' / ') || '-') + '</td>' +
                        '<td>' + SJ.Utils.escape(formatDateCN(t.hireDate)) + '</td>' +
                        '<td>' + SJ.Utils.escape(tRemarkText) + '</td>' +
                    '</tr>';
                });
            }
            tableHtml += '</tbody></table>';
            // 统计与落款（统一加 class：roster-footer / roster-stats / roster-signoff
            //                 —— @media print 中用 class 强 !important 兜底 flex 布局与字号，
            //                 避免被全局 style.css / display:revert 误覆盖）
            footerHtml =
                '<div class="roster-footer" style="margin-top:16px;font-size:14px;border-top:2px solid #d32f2f;padding-top:10px;">' +
                  // 统计信息：单行 3 段 space-between（教职工：合计/男/女）
                  '<div class="roster-stats" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:nowrap;">' +
                    '<span>合计：<b>' + rows.length + '</b> ' + (state.rosterType === 'student' ? '名' : '人') + '</span>' +
                    '<span>男：<b>' + (rows.filter(function(x){return x.gender==='男';}).length) + '</b> ' + (state.rosterType === 'student' ? '名' : '人') + '</span>' +
                    '<span>女：<b>' + (rows.filter(function(x){return x.gender==='女';}).length) + '</b> ' + (state.rosterType === 'student' ? '名' : '人') + '</span>' +
                    (state.rosterType === 'student' ?
                        '<span>住校生：<b>' + rows.filter(function(x){return x.liveInSchool==='1'||x.boarder==='1'||x.boarder==='4';}).length + '</b> 名</span>' +
                        '<span>走读生：<b>' + rows.filter(function(x){return x.boarder==='0'||x.boarder==='3';}).length + '</b> 名</span>'
                    : '') +
                  '</div>' +
                  // 落款：右对齐两行（榮玲康胶队中小学 + 日期）
                  '<div class="roster-signoff" style="display:flex;flex-direction:column;align-items:flex-end;row-gap:4px;">' +
                    '<span><b>' + SJ.Utils.escape(SJ.SCHOOL.nameCN) + '</b></span>' +
                    '<span>' + dateStr + '</span>' +
                  '</div>' +
                '</div>';
        }

        var overlayHtml =
            '<div class="print-preview-overlay" id="printOverlay">' +
              '<div class="print-preview-container">' +
                '<div class="print-preview-toolbar no-print">' +
                  '<span class="title">打印预览 - ' + title + '</span>' +
                  '<div class="d-flex gap-2">' +
                    '<button class="btn btn-primary btn-sm" id="btn-do-print"><i class="bi bi-printer"></i><span>打印</span></button>' +
                    '<button class="btn btn-secondary btn-sm" id="btn-close-print">关闭</button>' +
                  '</div>' +
                '</div>' +
                '<div class="print-preview-body">' +
                  '<div class="print-paper">' +
                    headerHtml +
                    tableHtml +
                    footerHtml +
                  '</div>' +
                '</div>' +
              '</div>' +
            '</div>';
        /* 追加到 body 直接子节点：
         *    ① 全局 style.css 的 body:has(.print-preview-overlay) #app > div 只会隐藏 #app 内部的主内容
         *    ② 不与 overlay 自身嵌套关系冲突，避免 @media print 级联误伤导致打样空白 */
        $('body').append(overlayHtml);
        $('#printOverlay').on('click', function (e) { if (e.target === this) { $(this).remove(); restoreMainContent(); } });
        $('#btn-close-print').on('click', function () { $(this).closest('.print-preview-overlay').remove(); restoreMainContent(); });
        $('#btn-do-print').on('click', function () {
            // 打印前仅设置 body 标记，主内容隐藏交给 @media print 级联完成（避免 JS 内联样式与 :has() 竞争）
            hideMainContent();
            setTimeout(function () {
                try { window.print(); } catch (e) { console.error(e); }
                // 打印后恢复（用户关闭打印对话框后）
                setTimeout(restoreMainContent, 500);
            }, 300);   /* 延时 300ms，等 @media print 级联彻底生效 */
        });

        // 辅助函数：隐藏/恢复主内容区域
        function hideMainContent() {
            $('body').addClass('printing-mode');
        }
        function restoreMainContent() {
            $('body').removeClass('printing-mode');
            $('#app').children().css({
                'display': '',
                'visibility': ''
            });
        }
    });

    // ========== 新增（直接在名册页面内打开新增弹窗） ==========
    $('#btn-add').on('click', function () {
        if (!currentTerm) { SJ.Utils.alert('请先选择学年学期'); return; }
        if (state.rosterType === 'student') {
            openStudentAddModal();
        } else {
            openTeacherAddModal();
        }
    });

    // ========== 删除（学生/教职工名册通用） ==========
    $content.on('change', '#checkAll', function () {
        $('.row-check').prop('checked', this.checked);
    });
    $('#btn-batch-del').on('click', function () {
        var ids = $('.row-check:checked').map(function () { return $(this).data('id'); }).get();
        var label = state.rosterType === 'student' ? '学生' : '教职工';
        if (ids.length === 0) { SJ.Utils.alert('请勾选要删除的' + label); return; }
        SJ.AdminGuard.requireAuth('批量删除' + label + '记录', function () {
            SJ.Utils.confirm('确认删除选中的 ' + ids.length + ' 个' + label + '吗？\n此操作不可恢复！', function(){
                var key = state.rosterType === 'student' ? SJ.KEYS.STUDENTS : SJ.KEYS.TEACHERS;
                // 先级联清理关联数据，再删名册人员（Dao.save 会统一同步磁盘备份）
                SJ.Dao.cascadeRemovePeople(state.rosterType, ids, currentTerm);
                SJ.Dao.batchRemove(key, ids);
                SJ.Utils.alert('删除成功');
                renderTableAndStat();
                renderSide();
            });
        });
    });

    // 清除当前名册的全部人员（仅清名册本身，不级联删成绩/德育/收费等关联数据）
    $('#btn-clear-all').on('click', function () {
        var label = state.rosterType === 'student' ? '学生' : '教职工';
        var key = state.rosterType === 'student' ? SJ.KEYS.STUDENTS : SJ.KEYS.TEACHERS;
        var all = SJ.Dao.listByTerm(key, currentTerm) || [];
        if (all.length === 0) { SJ.Utils.alert('当前名册暂无' + label + '，无需清除'); return; }
        SJ.Utils.confirm('确认清除当前名册全部 ' + all.length + ' 个' + label + '吗？\n此操作不可恢复！', function () {
            SJ.AdminGuard.requireAuth('清除' + label + '名册', function () {
                var ids = all.map(function (x) { return x.id; });
                // 先级联清理当前学期关联（成绩/德育/收费/校卡/住宿等），再清名册，避免悬挂孤儿记录
                SJ.Dao.cascadeRemovePeople(state.rosterType, ids, currentTerm);
                SJ.Dao.batchRemove(key, ids);
                SJ.Utils.alert('已清除 ' + all.length + ' 个' + label + '的名册记录', 'success');
                renderTableAndStat();
                renderSide();
            });
        });
    });

    // ========== 绑定证件照根目录（File System Access，一次性授权，之后自动带图） ==========
    $('#btn-sync-photo-dir').on('click', function () {
        if (!window.SJ || !SJ.PhotoDir || !SJ.PhotoDir.supported()) {
            SJ.Utils.alert('当前浏览器不支持文件夹授权，请改用「导入证件照」按钮（选文件夹同样能自动匹配）。');
            return;
        }
        SJ.PhotoDir.pick().then(function (handle) {
            return SJ.PhotoDir.ensurePermission(handle).then(function (ok) {
                if (!ok) return { matched: 0, unmatched: [], total: 0, denied: true };
                return SJ.PhotoDir.syncAll(handle, ['student', 'teacher']);
            });
        }).then(function (res) {
            if (res.denied) { SJ.Utils.alert('未获得目录读取权限，绑定取消。'); return; }
            renderTableAndStat();
            SJ.Utils.alert('证件照目录已绑定：命中 ' + res.matched + ' 人（可匹配 ' + res.total + ' 人）。\n' +
                '之后打开学生/教职工详情、导出 Excel 或 Word 都会自动带照片，不需要再手动导入。');
        }).catch(function (e) {
            if (e && e.name === 'AbortError') return;   // 用户取消
            SJ.Utils.alert('绑定失败：' + ((e && e.message) || e));
        });
    });

    // ========== 批量导入证件照（选文件夹，按文件名=姓名/学号自动匹配） ==========
    $('#btn-import-photo').on('click', function () {
        var isStudent = state.rosterType === 'student';
        var label = isStudent ? '学生' : '教职工';
        var $inp = $('<input type="file" webkitdirectory directory multiple accept="image/*" style="display:none;">');
        $('body').append($inp);
        $inp.on('change', function () {
            var files = Array.prototype.slice.call(this.files || []).filter(function (f) { return /\.(jpe?g|png|webp|bmp)$/i.test(f.name); });
            if (!files.length) { SJ.Utils.alert('选的文件夹里没有图片文件'); $inp.remove(); return; }
            var key = isStudent ? SJ.KEYS.STUDENTS : SJ.KEYS.TEACHERS;
            var people = SJ.Dao.listByTerm(key, currentTerm) || [];
            var byName = {}, byNo = {};
            people.forEach(function (p) {
                var nm = String(p.name || '').replace(/\s+/g, '');
                if (nm) byName[nm] = p;
                var no = String(p.studentNo || p.staffNo || p.id || '').trim();
                if (no) byNo[no] = p;
            });
            var matched = [], unmatched = [], pending = files.length;
            function step() { pending--; if (pending === 0) finish(); }
            files.forEach(function (f) {
                var base = f.name.replace(/\.[^.]+$/, '').replace(/\s+/g, '');
                var hit = byName[base] || byNo[base] || null;
                if (!hit) {
                    // 文件名里带了姓名或编号（如「李阿明-01」「L2026001李阿明」）
                    var k;
                    for (k in byName) { if (base.indexOf(k) >= 0) { hit = byName[k]; break; } }
                    if (!hit) { for (k in byNo) { if (base.indexOf(k) >= 0) { hit = byNo[k]; break; } } }
                }
                if (!hit) { unmatched.push(f.name); step(); return; }
                var reader = new FileReader();
                reader.onload = function (e) {
                    SJ.Dao.patch(key, hit.id, { photo: e.target.result });
                    matched.push(hit.name);
                    step();
                };
                reader.onerror = function () { unmatched.push(f.name); step(); };
                reader.readAsDataURL(f);
            });
            function finish() {
                $inp.remove();
                renderTableAndStat();
                SJ.Utils.alert('证件照导入完成：匹配 ' + matched.length + ' 张' +
                    (unmatched.length ? '，未匹配 ' + unmatched.length + ' 个文件（' + unmatched.slice(0, 5).join('、') + (unmatched.length > 5 ? ' 等' : '') + '）' : '') +
                    '。文件名需与姓名一致（支持 jpg/png）。');
            }
        });
        $inp.trigger('click');
    });

    // ========== 导出篮：加入 / 切换显示 / 移除 / 清空 / 导出 ==========
    // 加入导出篮：把当前页勾选的 row-check 对应 id 加入 basket，按当前 rosterType 标记 type
    $('#btn-add-basket').on('click', function () {
        var ids = $('.row-check:checked').map(function () {
            var id = $(this).data('id');
            // data-id 可能是数字或字符串，统一转字符串以便去重比较
            return id == null ? '' : String(id);
        }).get().filter(function (x) { return x; });
        if (ids.length === 0) {
            SJ.Utils.alert('请先勾选要加入导出篮的学生/教职工');
            return;
        }
        var type = state.rosterType;
        var existing = {};
        basket.forEach(function (x) { existing[x.type + '|' + x.id] = true; });
        var added = 0;
        ids.forEach(function (id) {
            var key = type + '|' + id;
            if (!existing[key]) {
                basket.push({ type: type, id: id });
                existing[key] = true;
                added++;
            }
        });
        saveBasket();
        refreshBasketBadge();
        // 取消当前页勾选，避免重复加入
        $('.row-check').prop('checked', false);
        $('#checkAll').prop('checked', false);
        SJ.Utils.alert('已加入导出篮：' + added + ' 项' + (added < ids.length ? '（其中 ' + (ids.length - added) + ' 项已存在，跳过）' : ''));
        // 若面板已展开，刷新列表
        if ($('#basketPanel').hasClass('show')) renderBasket();
    });
    // 切换导出篮面板显示
    $('#btn-show-basket').on('click', function () {
        var $panel = $('#basketPanel');
        var isOpen = $panel.hasClass('show');
        if (isOpen) {
            $panel.removeClass('show');
        } else {
            renderBasket();
            $panel.addClass('show');
        }
    });
    // 关闭面板
    $('#btn-close-basket').on('click', function () {
        $('#basketPanel').removeClass('show');
    });
    // 移除单个项（事件委托）
    $basketPanel.on('click', '.btn-remove', function () {
        var idx = parseInt($(this).data('idx'), 10);
        if (isNaN(idx)) return;
        basket.splice(idx, 1);
        saveBasket();
        refreshBasketBadge();
        renderBasket();
    });
    // 清空导出篮
    $('#btn-basket-clear').on('click', function () {
        if (!basket.length) { SJ.Utils.alert('系统暂无数据，不支持导出/清除', 'warning'); return; }
        SJ.Utils.confirm('确定清空导出篮中的全部 ' + basket.length + ' 项吗？', function () {
            basket = [];
            saveBasket();
            refreshBasketBadge();
            renderBasket();
            SJ.Utils.alert('已清空');
        });
    });
    // 从导出篮导出 txt：按 type 分组，分别调用 exportRosterToTxt（保持字段口径一致）
    $('#btn-basket-export-txt').on('click', function () {
        if (!basket.length) { SJ.Utils.alert('系统暂无数据，不支持导出/清除', 'warning'); return; }
        var students = SJ.Dao.listByTerm(SJ.KEYS.STUDENTS, currentTerm);
        var teachers = SJ.Dao.listByTerm(SJ.KEYS.TEACHERS, currentTerm);
        var stuMap = {}, tchMap = {};
        students.forEach(function (s) { stuMap[s.id] = s; });
        teachers.forEach(function (t) { tchMap[t.id] = t; });
        var stuRows = [], tchRows = [];
        basket.forEach(function (item) {
            if (item.type === 'student') {
                if (stuMap[item.id]) stuRows.push(stuMap[item.id]);
            } else {
                if (tchMap[item.id]) tchRows.push(tchMap[item.id]);
            }
        });
        if (!stuRows.length && !tchRows.length) {
            SJ.Utils.alert('导出篮中无当前学期的有效记录');
            return;
        }
        // 学生 txt（如有）
        if (stuRows.length) {
            exportRosterToTxt(stuRows, 'student', '导出篮（共' + stuRows.length + '人）');
        }
        // 教职工 txt（如有）：稍延迟，避免与 txt 文件下载冲突
        if (tchRows.length) {
            setTimeout(function () {
                exportRosterToTxt(tchRows, 'teacher', '导出篮（共' + tchRows.length + '人）');
            }, stuRows.length ? 600 : 0);
        }
    });
    // 从导出篮导出 Excel：复用 ExcelExport.exportStudentRoster / exportTeachers
    $('#btn-basket-export-excel').on('click', function () {
        if (!basket.length) { SJ.Utils.alert('系统暂无数据，不支持导出/清除', 'warning'); return; }
        var students = SJ.Dao.listByTerm(SJ.KEYS.STUDENTS, currentTerm);
        var teachers = SJ.Dao.listByTerm(SJ.KEYS.TEACHERS, currentTerm);
        var grades = SJ.Dao.listByTerm(SJ.KEYS.GRADES, currentTerm);
        var classes = SJ.Dao.listByTerm(SJ.KEYS.CLASSES, currentTerm);
        var stuMap = {}, tchMap = {};
        students.forEach(function (s) { stuMap[s.id] = s; });
        teachers.forEach(function (t) { tchMap[t.id] = t; });
        var stuRows = [], tchRows = [];
        basket.forEach(function (item) {
            if (item.type === 'student') {
                if (stuMap[item.id]) stuRows.push(stuMap[item.id]);
            } else {
                if (tchMap[item.id]) tchRows.push(tchMap[item.id]);
            }
        });
        if (!stuRows.length && !tchRows.length) {
            SJ.Utils.alert('导出篮中无当前学期的有效记录');
            return;
        }
        if (stuRows.length) {
            var _ayS = '', _tlS = '';
            if (currentTerm) {
                var _ymS = currentTerm.match(/^(\d{4}-\d{4})/);
                if (_ymS) _ayS = _ymS[1];
                var _tmS = currentTerm.match(/(第一学期|第二学期)/);
                if (_tmS) _tlS = _tmS[1];
            }
            ExcelExport.exportStudentRoster(stuRows, grades, classes,
                { grouped: false, multiClass: true, gradeLabel: '全部', scopeLabel: '导出篮', academicYear: _ayS, termLabel: _tlS, dormExitMap: getDormExitMap() },
                ExcelExport.makeFileName(currentTerm, '学生花名册', '导出篮'));
        }
        if (tchRows.length) {
            setTimeout(function () {
                var _ay = '', _tl = '';
                if (currentTerm) {
                    var _ym = currentTerm.match(/^(\d{4}-\d{4})/);
                    if (_ym) _ay = _ym[1];
                    var _tm = currentTerm.match(/(第一学期|第二学期)/);
                    if (_tm) _tl = _tm[1];
                }
                ExcelExport.exportTeachers(tchRows,
                    ExcelExport.makeFileName(currentTerm, '教职工名册', '导出篮'),
                    { academicYear: _ay, termLabel: _tl, scopeLabel: '导出篮' });
            }, stuRows.length ? 600 : 0);
        }
    });

    // ========== Excel 导入：变更识别 / 对比 / 更新预览（学生/教职工通用） ==========
    // 规则：Excel 行命中"当前学期已有同一人"时不再盲目跳过，而是逐字段对比；
    //      有差异的进变更预览由用户确认后更新，无差异的计为"无变化"；Excel 空单元格一律不清空系统原值。
    // 住宿情况：存储码 0走读/1住校/2胶农/3走读+胶农/4住校+胶农 <-> 文本
    function irBoarderText(v) {
        var m = { '0': '走读', '1': '住校', '2': '胶农', '3': '走读+胶农', '4': '住校+胶农' };
        v = $.trim(v == null ? '' : v);
        return m[v] || v;
    }
    function irBoarderStore(v) {
        v = $.trim(v == null ? '' : v);
        var map = { '住校': '1', '走读': '0', '胶农': '2', '走读+胶农': '3', '住校+胶农': '4' };
        return (map[v] !== undefined) ? map[v] : v;
    }
    // 从「类型」末尾的「· 住校 / · 走读 / · 走读（一餐） / · 走读（两餐）」推导住宿情况存储码（0走读 / 1住校）；无该后缀返回 ''
    // 供导入时「住宿情况」列空着的情况下识别提取（如"普通胶农子女 · 住校" → '1'；"普通胶农子女 · 走读（一餐）" → '0'）
    function irBoarderFromType(typeText) {
        var t = $.trim(typeText == null ? '' : String(typeText));
        if (/住校(（一餐）|（两餐）)?\s*$/.test(t)) return '1';
        if (/走读(（一餐）|（两餐）)?\s*$/.test(t)) return '0';
        return '';
    }
    function irEscape(v) { return SJ.Utils.escape(v == null ? '' : String(v)); }

    // 类型列解析：导出时退学标记拼在类型末尾（如"普通胶农子女 · 走读（退学）"），导回时拆回 remark + dropout
    // 同时兼容旧格式（末尾直接跟"退学"无括号）
    function irParseType(raw) {
        return irParseTag(raw, '退学');
    }
    // 教职工备注列解析：
    // ① 末尾的（离职）标记优先拆解（如"外出培训（离职）" → 备注"外出培训" + 离职）；
    // ② 备注文本中任意位置包含"离职"二字也算离职（如直接写"离职"/"已离职"）。
    function irParseResign(raw) {
        var p = irParseTag(raw, '离职');
        if (p.flag) return { remark: p.remark, resign: true };
        return { remark: p.remark, resign: p.remark.indexOf('离职') >= 0 };
    }
    // 综合判断一行学生是否退学/退宿：
    // ①「类型」列末尾的（退学）标记（irParseType）；
    // ②「备注」列文本中包含"退学"二字（用户直接在备注里写退学）。
    // ③「备注」列文本中包含"退宿"二字（学杂费管理的退宿标记，导出时写在备注末尾）。
    // 两者任一命中即为退学；退宿标记会从备注正文中移除，回写到学杂费记录。
    function irStudentDropout(typeRaw, noteRaw) {
        var pi = irParseType(typeRaw);
        var note = $.trim(noteRaw == null ? '' : String(noteRaw));
        var fromNote = note.indexOf('退学') >= 0;
        var dorm = note.indexOf('退宿') >= 0;
        var noteClean = irParseTag(note, '退学').remark;
        if (dorm) {
            noteClean = $.trim(noteClean.replace(/(?:已|提前|中途)?退宿/g, '').replace(/^[\s,，、;；/\\·-]+|[\s,，、;；/\\·-]+$/g, ''));
            // 导出顺序为「备注 + 退学 + 退宿」，移除退宿后末尾可能仍残留退学标记
            noteClean = irParseTag(noteClean, '退学').remark;
        }
        return { remark: pi.remark, dropout: pi.dropout || fromNote, note: noteClean, dorm: dorm };
    }
    // 通用：拆出末尾状态标记。优先识别带括号"（XX）"；裸后缀"XX"仅在整词即为标记、
    // 或标记前是分隔符（空格/顿号/逗号等）时才拆，避免"已离职"被错拆成"已"。
    // 返回 { remark: 剩余文本, flag: 是否带末尾标记 }
    function irParseTag(raw, tag) {
        var t = $.trim(raw == null ? '' : String(raw));
        var wrapped = '（' + tag + '）';
        if (t.length >= wrapped.length && t.slice(-wrapped.length) === wrapped) {
            return { remark: $.trim(t.slice(0, -wrapped.length)), flag: true };
        }
        if (t === tag) {
            return { remark: '', flag: true };
        }
        if (t.length > tag.length && t.slice(-tag.length) === tag) {
            var prevChar = t.charAt(t.length - tag.length - 1);
            if (' 　,，、;；/\\·-'.indexOf(prevChar) >= 0) {
                return { remark: $.trim(t.slice(0, -tag.length)), flag: true };
            }
        }
        return { remark: t, flag: false };
    }

    // 学生字段对比。ctx: { gradeId, classId, gradeName, className, gm, cm, fmtDate }
    // 返回 diffs: [{key,label,oldText,newText,storeVal?,gradeId?,classId?}]
    function buildStudentImportDiffs(rec, r, ctx) {
        var diffs = [];
        function cmp(key, label, raw, fmt) {
            if (raw === undefined || raw === null) return; // Excel 未提供该列 → 不动
            var nv = $.trim(fmt ? fmt(raw) : String(raw));
            if (!nv) return;                                 // 空值不清空
            var ov = $.trim(rec[key] == null ? '' : String(rec[key]));
            if (nv === ov) return;
            diffs.push({ key: key, label: label, oldText: ov || '（空）', newText: nv, storeVal: nv });
        }
        cmp('gender', '性别', r.gender);
        cmp('birthday', '出生日期', r.birthday, ctx.fmtDate);
        cmp('nativePlace', '籍贯', r.nativePlace);
        cmp('ethnicity', '民族', r.ethnicity);
        cmp('householdAddress', '户口所在地', r.householdAddress);
        cmp('address', '家庭住址', r.address);
        cmp('guardianName', '监护人', r.guardianName);
        cmp('guardianPhone', '监护电话', r.guardianPhone);
        cmp('enrollDate', '入学日期', r.enrollDate, ctx.fmtDate);
        // 入学日期变更 → 学籍号日期段联动更新（一人一籍，号中的年月日跟随修正，预览中一并显示）
        if (r.enrollDate !== undefined && r.enrollDate !== null && $.trim(String(r.enrollDate)) !== '') {
            var _nvEd = $.trim(ctx.fmtDate ? ctx.fmtDate(r.enrollDate) : String(r.enrollDate));
            if (_nvEd && _nvEd !== $.trim(rec.enrollDate || '')) {
                var _newSNo = SJ.Utils.rebuildStudentNoByEnroll(rec.studentNo, _nvEd, rec.id);
                if (_newSNo && _newSNo !== rec.studentNo) {
                    diffs.push({ key: 'studentNo', label: '学籍号', oldText: rec.studentNo || '（空）', newText: _newSNo, storeVal: _newSNo });
                }
            }
        }
        // 类型列拆解：退学标记拼在类型末尾（如"普通胶农子女 · 走读（退学）"）；
        // 同时识别「备注」列中写的"退学"
        var pi = irStudentDropout(r.remark, r._rawNote);
        cmp('remark', '类型', pi.remark);
        cmp('position', '备注', pi.note);
        // 退学状态变化
        if (pi.dropout !== !!rec.dropout) {
            diffs.push({
                key: 'dropout', label: '退学',
                oldText: rec.dropout ? '（退学）' : '（空）',
                newText: pi.dropout ? '（退学）' : '（空）',
                storeVal: pi.dropout
            });
        }
        // 退宿：学杂费管理已有退宿日期则无需变更；本次 Excel 备注含「退宿」且系统无记录时提示，
        // 实际写入收费记录（见 sFinishImport），不落在学生档案字段上。
        if (pi.dorm && !(ctx.dormExitMap && ctx.dormExitMap[rec.id])) {
            diffs.push({ key: '__dorm__', label: '退宿', oldText: '（空）', newText: '（退宿）' });
        }
        // 住宿情况：Excel 填了值按值归一化；未填时从「类型」末尾的「· 住校 / · 走读 / · 走读（一餐） / · 走读（两餐）」识别提取
        var _rawB = $.trim(r.boarder == null ? '' : String(r.boarder));
        var nvB = _rawB ? irBoarderStore(_rawB) : irBoarderFromType(pi.remark);
        if (nvB) {
            var ovB = $.trim(rec.boarder == null ? '' : String(rec.boarder));
            if (nvB !== ovB) {
                diffs.push({ key: 'boarder', label: '住宿情况', oldText: irBoarderText(ovB) || '（空）', newText: irBoarderText(nvB), storeVal: nvB });
            }
        }
        // 年级/班级（调班/调年级）
        if (ctx.gradeId && ctx.classId && (ctx.gradeId !== rec.gradeId || ctx.classId !== rec.classId)) {
            var oldGC = ((ctx.gm[rec.gradeId] || '') + (ctx.cm[rec.classId] || '')) || '（空）';
            diffs.push({
                key: '__gradeClass__', label: '年级/班级', oldText: oldGC,
                newText: ctx.gradeName + ctx.className, gradeId: ctx.gradeId, classId: ctx.classId
            });
        }
        return diffs;
    }

    // 教职工字段对比。fmtDate: 日期归一化函数
    function buildTeacherImportDiffs(rec, r, fmtDate) {
        var diffs = [];
        function cmp(key, label, raw, fmt) {
            if (raw === undefined || raw === null) return;
            var nv = $.trim(fmt ? fmt(raw) : String(raw));
            if (!nv) return;
            var ov = $.trim(rec[key] == null ? '' : String(rec[key]));
            if (nv === ov) return;
            diffs.push({ key: key, label: label, oldText: ov || '（空）', newText: nv, storeVal: nv });
        }
        cmp('gender', '性别', r.gender);
        cmp('idCard', '身份证号', r.idCard);
        cmp('nativePlace', '籍贯', r.nativePlace);
        cmp('ethnicity', '民族', r.ethnicity);
        cmp('education', '学历', r.education);
        cmp('birthday', '出生日期', r.birthday, fmtDate);
        cmp('address', '家庭住址', r.address);
        cmp('position', '职务', r.position);
        cmp('phone', '联系电话', r.phone);
        cmp('phone2', '电话2', r.phone2);
        cmp('hireDate', '入职日期', r.hireDate, fmtDate);
        cmp('department', '所属部门', r.department);
        // 任教类别：新旧写法归一（缅文/英文老师 = 缅英文老师），只改名不报差异
        (function () {
            var raw = (r.staffCat === undefined || r.staffCat === null) ? '' : $.trim(String(r.staffCat));
            if (!raw) return;
            var nv = SJ.Utils.staffCatValue({ staffCat: raw });
            var ov = SJ.Utils.staffCatValue(rec);
            if (nv === ov) return;
            // 导出时「任教类别」列是按 职务/部门 推断后写出来的（staffCatName 有回退），
            // 导入时旧值也要用同一口径比，否则「本来就是这么显示的」也会被当成一次变更。
            if (SJ.Utils.staffCatName && nv === SJ.Utils.staffCatName(rec)) return;
            diffs.push({ key: 'staffCat', label: '任教类别', oldText: ov || '（空）', newText: nv, storeVal: nv });
        })();
        // 备注列拆解：离职标记拼在备注末尾（如"外出培训（离职）"）
        var piT = irParseResign(r.remark);
        cmp('remark', '备注', piT.remark);
        // 离职状态变化
        if (piT.resign !== !!rec.resign) {
            diffs.push({
                key: 'resign', label: '离职',
                oldText: rec.resign ? '（离职）' : '（空）',
                newText: piT.resign ? '（离职）' : '（空）',
                storeVal: piT.resign
            });
        }
        return diffs;
    }

    // 把一组 diff 应用到档案对象
    function applyImportDiffs(rec, diffs) {
        diffs.forEach(function (d) {
            if (d.key === '__gradeClass__') {
                rec.gradeId = d.gradeId;
                rec.classId = d.classId;
            } else if (d.key === '__dorm__') {
                // 退宿写入收费记录，不是学生档案字段
            } else {
                rec[d.key] = d.storeVal;
            }
        });
    }

    // 变更预览弹窗。onDone(action)：'apply'=确认更新并新增 / 'skip'=仅新增 / 'cancel'=取消
    function showImportReview(kind, updates, summary, onDone) {
        var fieldCount = 0;
        var html = '';
        updates.forEach(function (u, i) {
            fieldCount += u.diffs.length;
            var rows = u.diffs.map(function (d) {
                return '<tr><th>' + irEscape(d.label) + '</th>' +
                       '<td class="ir-old">' + irEscape(d.oldText) + '</td>' +
                       '<td class="ir-new">' + irEscape(d.newText) + '</td></tr>';
            }).join('');
            html += '<div class="ir-person">' +
                        '<div class="ir-person-head">' +
                            '<span class="ir-line">第' + u.line + '行</span>' +
                            irEscape(u.name) +
                            (u.noText ? '（' + irEscape(u.noText) + '）' : '') +
                            (u.warn ? '<span class="ir-warn">⚠ ' + irEscape(u.warn) + '</span>' : '') +
                        '</div>' +
                        '<table class="ir-table"><tbody>' + rows + '</tbody></table>' +
                    '</div>';
        });
        $('#irTitle').text('检测到 ' + updates.length + ' 名' + kind + '的信息有变更');
        var sumHtml = 'Excel 中共有 <b>' + updates.length + '</b> 人的 ' + fieldCount + ' 处内容与系统当前数据不同' +
                      '；无变化 <b>' + summary.noChange + '</b> 人；将作为新人新增 <b>' + summary.addCount + '</b> 人' +
                      (summary.errorCount ? '；错误/跳过 ' + summary.errorCount + ' 行' : '') +
                      '<br>请核对下面的 <span class="text-muted">原内容</span> → <span class="text-danger">新内容</span>，确认后系统将按 Excel 更新（空单元格不会清空原有信息）。';
        $('#irSummary').html(sumHtml);
        $('#irBody').html(html);
        $('#irBtnSkip').toggle(summary.addCount > 0);
        $('#import-review-overlay').css('display', 'flex');

        $('#irBtnOk').off('click.ir').on('click.ir', function () {
            $('#import-review-overlay').hide();
            onDone('apply');
        });
        $('#irBtnSkip').off('click.ir').on('click.ir', function () {
            $('#import-review-overlay').hide();
            onDone('skip');
        });
        $('#irBtnCancel').off('click.ir').on('click.ir', function () {
            $('#import-review-overlay').hide();
            onDone('cancel');
        });
    }

    // 学生名册专用导入映射：「备注」先读入 _rawNote，避免覆盖「类型」；
    // 后续拆出退学状态，并将备注正文写入 position。
    var ROSTER_STUDENT_IMPORT_MAP = {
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
        // 读入临时字段，不直接映射到 remark；备注正文写入 position，退学标记仍会被识别。
        '备注': '_rawNote'
    };

    // 导入校验结果分类：已存在/重复/相似提示等可跳过的信息算 warning；
    // 必填项缺失、年级不存在等导致该行无法导入的问题算 error（有 error 时整份文件禁止写入）
    function splitImportIssues(list) {
        var errors = [], warnings = [];
        (list || []).forEach(function (m) {
            if (/⚠/.test(m) || /已存在/.test(m) || /重复/.test(m) || /出现多行/.test(m) || /无变化/.test(m)) {
                warnings.push(m);
            } else {
                errors.push(m);
            }
        });
        return { errors: errors, warnings: warnings };
    }

    // ========== Excel 导入（学生/教职工名册通用） ==========
    $('#btn-import').on('click', function () {
        $('#importFile').val('');
        $('#importFile').click();
    });
    $('#importFile').on('change', function (e) {
        var file = e.target.files[0];
        if (!file) return;
        var importType = state.rosterType === 'teacher' ? 'teacher' : 'student';
        // 教职工：并行读取文件中的简历表（照片、学历学位、岗位、履历）
        var profilesPromise = importType === 'teacher' && ExcelExport.readTeacherProfiles
            ? new Promise(function (resolve) {
                ExcelExport.readTeacherProfiles(file, function (err, list) {
                    resolve(err ? [] : (list || []));
                });
            })
            : Promise.resolve([]);

        // 按文件名识别学期：兼容「2024-2025第一学期」和「2024-2025学年第一学期」两种写法
        // 与当前学期不一致时，自动切换到文件所属学期后再导入；识别不到则沿用当前学期
        var fileTermMatch = String(file.name || '').match(/(\d{4}-\d{4})\s*(?:学年(?:度)?)?\s*(第一学期|第二学期)/);
        var fileTerm = fileTermMatch ? fileTermMatch[1] + fileTermMatch[2] : '';
        var termSwitched = false;
        function applyFileTerm() {
            if (!fileTerm || fileTerm === currentTerm) return;
            if (SJ.Utils.listTerms().indexOf(fileTerm) < 0) SJ.Utils.addTerm(fileTerm);
            SJ.Utils.setCurrentTerm(fileTerm);
            currentTerm = fileTerm;
            if (typeof SJ.ensureDefaultGrades === 'function') SJ.ensureDefaultGrades(fileTerm);
            $('#globalTermSelect').val(fileTerm);
            termSwitched = true;
        }

        ExcelExport.importExcel(file, function (err, rows, meta) {            if (err) { SJ.Utils.alert('导入失败：' + err); return; }
            if (rows.length === 0) { SJ.Utils.alert('未解析到有效数据'); return; }
            // 文件名未带学期时，用工作表标题里的学期兜底（导出模板标题均含学期）
            if (!fileTerm && meta && meta.term) fileTerm = meta.term;

            // ====== 教职工导入分支 ======
            if (importType === 'teacher') {
                // 交叉校验：检测是否误导入了学生名册
                // 教职工特有字段（学生名册绝不会有）：工号/身份证号/职务/入职日期/部门/学历/职称
                // 注意：phone 不能用，因为学生名册的"联系电话"列在 TEACHER_IMPORT_MAP 中也会映射到 phone
                var _teaFields = ['teacherNo', 'idCard', 'position', 'hireDate', 'department', 'education', 'title'];
                var _hasTeaField = false;
                for (var _i = 0; _i < rows.length; _i++) {
                    for (var _j = 0; _j < _teaFields.length; _j++) {
                        if (rows[_i][_teaFields[_j]]) { _hasTeaField = true; break; }
                    }
                    if (_hasTeaField) break;
                }
                if (!_hasTeaField) {
                    SJ.Utils.alert('未检测到教职工字段，该文件可能是学生名册，请切换模式');
                    return;
                }
                // 学期以文件名为准：与当前学期不一致时自动切换
                applyFileTerm();
                // ① 当前学期集合：用于"该学期内是否已录入同一人"的判定（命中=跳过）
                var teachers = SJ.Dao.listByTerm(SJ.KEYS.TEACHERS, currentTerm);
                var existTeacherNos = {};
                var existTIdentity = {};
                var existTNameGender = {};
                teachers.forEach(function (t) {
                    if (t.teacherNo) existTeacherNos[t.teacherNo] = true;
                    var _nm = tNameNorm(t.name);
                    var _gd = $.trim(t.gender || '');
                    var _bd = $.trim(t.birthday || '');
                    if (_nm && _bd) existTIdentity[_nm + '|' + _gd + '|' + _bd] = true;
                    if (_nm && _gd) existTNameGender[_nm + '|' + _gd] = (existTNameGender[_nm + '|' + _gd] || 0) + 1;
                });
                // ② 跨学期全局集合：用于识别同个人是否上学期已存在 → 复用旧工号
                var globalAllTeachers = SJ.Dao.list(SJ.KEYS.TEACHERS) || [];
                // 身份证号 -> 工号
                var globalTidToNo = {};
                // 工号 -> 该号是否已在系统中（任意学期），用于「文件填了工号」时的判定
                var globalTNoExists = {};
                // 姓名+性别+生日 -> 工号 （唯一命中时才有效，用于没身份证号的教师）
                var globalTIdentToNos = {};
                // ③ 当前学期档案查找（对象引用取自 globalAllTeachers，更新后随全局数组一并保存）
                var curTByNo = {};        // 工号 -> 当前学期记录
                var curTByIdHits = {};    // 身份证号 -> [当前学期记录]
                var curTByIdentHits = {}; // 姓名|性别|生日 -> [当前学期记录]
                globalAllTeachers.forEach(function (t) {
                    var _n = tNameNorm(t.name);
                    var _g = $.trim(t.gender || '');
                    var _b = $.trim(t.birthday || '');
                    var _id = $.trim(t.idCard || '');
                    if (_id && t.teacherNo) globalTidToNo[_id] = t.teacherNo;
                    if (t.teacherNo) globalTNoExists[t.teacherNo] = true;
                    if (_n && _g && _b && t.teacherNo) {
                        var k = _n + '|' + _g + '|' + _b;
                        globalTIdentToNos[k] = globalTIdentToNos[k] || [];
                        globalTIdentToNos[k].push(t.teacherNo);
                    }
                    if (t.term === currentTerm) {
                        if (t.teacherNo) curTByNo[t.teacherNo] = t;
                        if (_id) { (curTByIdHits[_id] = curTByIdHits[_id] || []).push(t); }
                        if (_n && _g && _b) {
                            var ck = _n + '|' + _g + '|' + _b;
                            (curTByIdentHits[ck] = curTByIdentHits[ck] || []).push(t);
                        }
                    }
                });
                var tUpdates = []; // 命中当前学期且有字段差异的待更新记录
                var tNoChange = 0; // 命中当前学期且无任何差异
                var tBatchMatchedIds = {}; // 本批次已命中更新的档案 ID（防止同一人多行重复更新）

                // 日期格式化（复用学生导入逻辑中的格式）
                function fmtDate(val) {
                    if (!val && val !== 0) return '';
                    if (typeof val === 'number') {
                        var d = new Date(Math.round((val - 25569) * 86400 * 1000));
                        var m = ('0' + (d.getUTCMonth() + 1)).slice(-2);
                        var day = ('0' + d.getUTCDate()).slice(-2);
                        return d.getUTCFullYear() + '-' + m + '-' + day;
                    }
                    var str = String(val).trim();
                    var cn = str.match(/(\d{4})年(\d{1,2})月(\d{1,2})日?/);
                    if (cn) return cn[1] + '-' + ('0' + parseInt(cn[2], 10)).slice(-2) + '-' + (cn[3] ? ('0' + parseInt(cn[3], 10)).slice(-2) : '01');
                    var om = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
                    if (om) return om[1] + '-' + ('0' + parseInt(om[2], 10)).slice(-2) + '-' + ('0' + parseInt(om[3], 10)).slice(-2);
                    return str;
                }

                // 姓名比对键：去掉首尾和中间所有空白（含全角空格），避免「龙依娇 / 龙 依娇」被当成两个人各自建档
                function tNameNorm(v) {
                    return String(v == null ? '' : v).replace(/[\s\u3000]+/g, '');
                }

                // 预计算全校 R+8位日期+序号 格式的最大全局序号
                // 注意：工号全校全局连续，不按学期重置 → 必须扫描所有学期的教师
                var maxTSeq = 0;
                var allTeachers = SJ.Dao.list(SJ.KEYS.TEACHERS) || [];
                allTeachers.forEach(function (t) {
                    var no = t.teacherNo || '';
                    if (/^R\d{8}\d+$/.test(no)) {
                        var seq = parseInt(no.substring(9), 10);
                        if (!isNaN(seq) && seq > maxTSeq) maxTSeq = seq;
                    }
                });

                var tSuccess = 0, tSkip = 0, tErrors = [];
                var tReusedCount = 0, tNewCount = 0; // 在籍/新入籍计数
                var tNewList = []; // 新入籍教职工名单
                var tReusedList = []; // 在籍教职工名单
                var tToAdd = [];
                var tBatchNos = {}, tBatchIdentity = {}, tBatchNameGender = {}, tBatchNames = {};
                var tBaseTime = Date.now();

                rows.forEach(function (r, idx) {
                    var name = $.trim(r.name);
                    if (!name) { tErrors.push('第' + (idx + 2) + '行：姓名为空，已跳过'); tSkip++; return; }
                    var nameKey = SJ.Utils.tNameKey ? SJ.Utils.tNameKey(name) : name.replace(/[\s\u3000]+/g, '');
                    // 同一批次内同名（不论性别）→ 一律视为同一人重复出现，跳过
                    // （原来只按 姓名+性别 判重，性别列一填错就会漏判，同一个人被录成两条、各发一个工号）
                    if (nameKey && tBatchNames[nameKey]) {
                        tErrors.push('第' + (idx + 2) + '行：本批次中姓名「' + name + '」已出现过，该行已跳过（若确为两位同名老师，请先在姓名后加区分字再导入）');
                        tSkip++; return;
                    }
                    if (nameKey) tBatchNames[nameKey] = true;
                    var excelGender = $.trim(r.gender) || '男';
                    var excelBirthday = fmtDate(r.birthday);
                    var excelTeacherNo = $.trim(r.teacherNo);
                    var excelIdCard = $.trim(r.idCard);
                    var idKey = nameKey + '|' + excelGender + '|' + excelBirthday;

                    // ---------- 第0组：命中当前学期已有档案 → 逐字段对比，按变更更新而非跳过 ----------
                    var tExistRec = null;
                    if (excelTeacherNo && curTByNo[excelTeacherNo]) tExistRec = curTByNo[excelTeacherNo];
                    if (!tExistRec && excelIdCard) {
                        var _th1 = curTByIdHits[excelIdCard] || [];
                        if (_th1.length === 1) tExistRec = _th1[0];
                    }
                    if (!tExistRec && excelBirthday) {
                        var _th2 = curTByIdentHits[idKey] || [];
                        if (_th2.length === 1) tExistRec = _th2[0];
                    }
                    if (tExistRec) {
                        if (tBatchMatchedIds[tExistRec.id]) {
                            tErrors.push('第' + (idx + 2) + '行：本批次中 ' + name + '（' + (tExistRec.teacherNo || '') + '）出现多行，仅按第一行处理，该行已跳过');
                            tSkip++; return;
                        }
                        tBatchMatchedIds[tExistRec.id] = true;
                        var tDiffs = buildTeacherImportDiffs(tExistRec, r, fmtDate);
                        var tWarn = '';
                        if (excelTeacherNo && tExistRec.teacherNo && excelTeacherNo !== tExistRec.teacherNo) {
                            tWarn = 'Excel 填写工号 ' + excelTeacherNo + ' 与系统工号 ' + tExistRec.teacherNo + ' 不一致，已按「一人一号」以系统工号为准';
                        }
                        if (tDiffs.length) {
                            tUpdates.push({ rec: tExistRec, name: name, noText: '工号 ' + (tExistRec.teacherNo || ''), line: idx + 2, diffs: tDiffs, warn: tWarn });
                        } else {
                            tNoChange++;
                            if (tWarn) tErrors.push('第' + (idx + 2) + '行：⚠ ' + name + ' ' + tWarn + '（其余信息无变化）');
                        }
                        return;
                    }

                    // ---------- 第1组：当前学期查重（同一学期同一人不能重复 → 直接跳过） ----------
                    // 工号查重
                    if (excelTeacherNo) {
                        if (existTeacherNos[excelTeacherNo]) {
                            tErrors.push('第' + (idx + 2) + '行：当前学期工号 ' + excelTeacherNo + ' 已存在（' + name + '），已跳过');
                            tSkip++; return;
                        }
                        if (tBatchNos[excelTeacherNo]) {
                            tErrors.push('第' + (idx + 2) + '行：本批次中工号 ' + excelTeacherNo + ' 重复（' + name + '），已跳过');
                            tSkip++; return;
                        }
                    }
                    if (excelBirthday && existTIdentity[idKey]) {
                        tErrors.push('第' + (idx + 2) + '行：当前学期已存在 —— 姓名"' + name + '"、性别"' + excelGender + '"、出生日期"' + excelBirthday + '"，已跳过');
                        tSkip++; return;
                    }
                    if (excelBirthday && tBatchIdentity[idKey]) {
                        tErrors.push('第' + (idx + 2) + '行：本批次中核心身份重复 —— 姓名"' + name + '"、性别"' + excelGender + '"、出生日期"' + excelBirthday + '"，已跳过');
                        tSkip++; return;
                    }
                    var ngKey = nameKey + '|' + excelGender;
                    if (!excelBirthday) {
                        if (existTNameGender[ngKey] >= 1) {
                            tErrors.push('第' + (idx + 2) + '行：当前学期：姓名"' + name + '"、性别"' + excelGender + '" 已存在，已跳过');
                            tSkip++; return;
                        }
                        if (tBatchNameGender[ngKey]) {
                            tErrors.push('第' + (idx + 2) + '行：本批次中姓名"' + name + '"、性别"' + excelGender + '" 重复，已跳过');
                            tSkip++; return;
                        }
                    } else {
                        // 有生日时也要查「同名同性别」：库里那条可能生日为空或写法不同，光靠 姓名+生日 会漏判，
                        // 漏判的结果就是同一个人被重新发一个工号（本次要修的就是这个）
                        if (existTNameGender[ngKey] >= 1) {
                            tErrors.push('第' + (idx + 2) + '行：当前学期已有同名同性别教职工「' + name + '」（' + existTNameGender[ngKey] + ' 条），该行已跳过；确为另一位同名老师，请先在姓名后加区分字，或填身份证号后走单独补录');
                            tSkip++; return;
                        }
                        if (tBatchNameGender[ngKey]) {
                            tErrors.push('第' + (idx + 2) + '行：本批次中姓名"' + name + '"、性别"' + excelGender + '" 重复，已跳过');
                            tSkip++; return;
                        }
                    }

                    // ---------- 第2组：跨学期识别同一人 → 复用旧工号（一人一号终身不变） ----------
                    // 命中规则：身份证号 > 多字段加权匹配（统一工具）
                    var reusedNo = null;
                    if (excelIdCard && globalTidToNo[excelIdCard]) {
                        reusedNo = globalTidToNo[excelIdCard];
                    }
                    if (!reusedNo) {
                        // 统一身份匹配（多字段加权 + 按工号去重判唯一）
                        reusedNo = SJ.Utils.findExistingTeacherNo({
                            name: name,
                            gender: excelGender,
                            birthday: excelBirthday,
                            hireDate: fmtDate(r.hireDate) || '',
                            nativePlace: SJ.Utils.normalizeNativePlace(r.nativePlace) || '',
                            ethnicity: $.trim(r.ethnicity) || '',
                            idCard: excelIdCard
                        });
                    }

                    // ---------- 第3组：生成/定最终工号 ----------
                    // 规则：文件里填了工号 → 直接采用（不再查询/重编）；文件留空 → 复用历史号或新发号
                    var finalTNo;
                    if (excelTeacherNo) {
                        finalTNo = excelTeacherNo;
                        if (globalTNoExists[excelTeacherNo]) {
                            tReusedCount++; // 在籍：与系统历史工号一致
                            tReusedList.push(name + '（工号 ' + finalTNo + '）');
                        } else {
                            // 采用系统里原本没有的工号：同步抬高全局序号，避免后续新号与之重复
                            var _tAdoptM = /^R\d{8}(\d+)$/.exec(excelTeacherNo);
                            if (_tAdoptM) {
                                var _tAdoptSeq = parseInt(_tAdoptM[1], 10);
                                if (!isNaN(_tAdoptSeq) && _tAdoptSeq > maxTSeq) maxTSeq = _tAdoptSeq;
                            }
                            tNewCount++; // 新入籍：采用文件中的工号
                            tNewList.push(name + '（工号 ' + finalTNo + '）');
                        }
                        // 提示：该人历史工号与文件里的不一致（仍按文件采用）
                        if (reusedNo && reusedNo !== excelTeacherNo) {
                            tErrors.push('第' + (idx + 2) + '行：⚠ 该教职工（"' + name + '"）在系统中已有工号 ' + reusedNo + '，本次按文件填写的工号 ' + excelTeacherNo + ' 采用');
                        }
                    } else if (reusedNo) {
                        finalTNo = reusedNo;
                        tReusedCount++; // 在籍：复用历史工号
                        tReusedList.push(name + '（工号 ' + finalTNo + '）');
                        // 注意：复用工号不占 maxTSeq（因为他是旧人，不是新来的第X号）
                    } else {
                        // 真正的新教职工：发新号，maxTSeq 保持全校连续
                        var finalHireDate = fmtDate(r.hireDate) || SJ.Utils.today();
                        var hdParts = finalHireDate.split('-');
                        var hdYMD = hdParts.length === 3 ? hdParts[0] + hdParts[1] + hdParts[2] : (function () {
                            var d = new Date(finalHireDate);
                            return isNaN(d.getTime()) ? (new Date()).getFullYear() + '' + ('0' + (new Date().getMonth() + 1)).slice(-2) + ('0' + new Date().getDate()).slice(-2) : d.getFullYear() + '' + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2);
                        })();
                        maxTSeq += 1;
                        var tSeqStr = '' + maxTSeq;
                        if (tSeqStr.length < 2) tSeqStr = '0' + tSeqStr;
                        finalTNo = 'R' + hdYMD + tSeqStr;
                        tNewCount++; // 新入籍：分配新工号
                        tNewList.push(name + '（工号 ' + finalTNo + '）');
                        // 相似姓名去重提示：当前学期存在姓名相似的教职工，可能是重复录入
                        var _simT = SJ.Utils.findSimilarNames(name, teachers, { threshold: 0.6, topN: 3 });
                        if (_simT.length > 0) {
                            var _simTNames = _simT.map(function (c) { return c.name + '（' + Math.round(c.similarity * 100) + '%）'; }).join('、');
                            tErrors.push('第' + (idx + 2) + '行：⚠ 新教职工 "' + name + '" 与系统内已有教职工姓名相似：' + _simTNames + '，请确认是否为同一人（如为同一人请修改 Excel 姓名后重新导入）');
                        }
                    }

                    // 最终工号如果在当前学期或本批次内已经占用（用户可能同时导入两条不同身份证/生日但复用同一号的极端情况），跳过
                    if (existTeacherNos[finalTNo]) {
                        tErrors.push('第' + (idx + 2) + '行：最终工号 ' + finalTNo + ' 在当前学期已存在，已跳过');
                        tSkip++; return;
                    }
                    if (tBatchNos[finalTNo]) {
                        tErrors.push('第' + (idx + 2) + '行：最终工号 ' + finalTNo + ' 在本批次中重复，已跳过');
                        tSkip++; return;
                    }

                    // 记录本批次查重标识
                    tBatchNos[finalTNo] = true;
                    if (excelTeacherNo) tBatchNos[excelTeacherNo] = true;
                    if (excelBirthday) tBatchIdentity[idKey] = true;
                    tBatchNameGender[ngKey] = true;

                    var _piTAdd = irParseResign(r.remark);
                    tToAdd.push({
                        id: SJ.Utils.genId('T'),
                        teacherNo: finalTNo,
                        name: name,
                        gender: excelGender,
                        idCard: excelIdCard,
                        nativePlace: SJ.Utils.normalizeNativePlace(r.nativePlace),
                        ethnicity: $.trim(r.ethnicity),
                        education: $.trim(r.education),
                        birthday: excelBirthday,
                        address: $.trim(r.address),
                        position: $.trim(r.position),
                        phone: $.trim(r.phone),
                        phone2: $.trim(r.phone2),
                        hireDate: fmtDate(r.hireDate) || SJ.Utils.today(),
                        department: $.trim(r.department),
                        staffCat: SJ.Utils.staffCatValue({ staffCat: $.trim(r.staffCat) }),
                        remark: _piTAdd.remark,
                        resign: _piTAdd.resign,
                        resignDate: _piTAdd.resign ? SJ.Utils.today() : '',
                        createTime: tBaseTime + idx,
                        term: currentTerm
                    });
                    tSuccess++;
                });

                // 将简历表内容（照片、学历学位、岗位信息、履历）合并到当前学期已保存的教师记录
                // 匹配规则：优先工号，其次姓名（姓名仅在同名唯一时生效，避免张冠李戴）
                function applyTeacherProfiles(profileList, targetIds) {
                    if (!profileList || !profileList.length) return 0;
                    var all = SJ.Dao.list(SJ.KEYS.TEACHERS) || [];
                    var byNo = {}, byName = {};
                    all.forEach(function (t) {
                        if (t.term !== currentTerm) return;
                        if (targetIds && !targetIds[t.id]) return;
                        var no = $.trim(t.teacherNo || '');
                        if (no) byNo[no] = t;
                        var nm = $.trim(t.name || '');
                        if (nm) { (byName[nm] = byName[nm] || []).push(t); }
                    });
                    // 简历表本身没有工号单元格：从本次导入的名册行按姓名补齐工号（同名不唯一时不补）
                    var rowNoByName = {};
                    (rows || []).forEach(function (r) {
                        var nm = $.trim(r.name || '');
                        if (!nm) return;
                        if (rowNoByName[nm] === undefined) rowNoByName[nm] = $.trim(r.teacherNo || '');
                        else if (rowNoByName[nm] !== $.trim(r.teacherNo || '')) rowNoByName[nm] = '';
                    });
                    var resumes = SJ.Dao.list(SJ.KEYS.RESUMES) || [];
                    var resumesChanged = false, teacherChanged = false, appliedCount = 0;

                    function resumeKey(ownerId, r) {
                        return [ownerId, r.type || '', r.title || '', r.org || '',
                            r.startDate || '', r.endDate || '', r.certificate || '',
                            r.level || '', r.awardDate || ''].join('|');
                    }
                    var resumeKeys = {};
                    resumes.forEach(function (r) {
                        if (r.ownerType === 'teacher') resumeKeys[resumeKey(r.ownerId, r)] = true;
                    });

                    profileList.forEach(function (profile) {
                        var rec = null;
                        var pName = $.trim(profile.name || '');
                        var tNo = $.trim(profile.teacherNo || '') || rowNoByName[pName] || '';
                        if (tNo && byNo[tNo]) rec = byNo[tNo];
                        if (!rec) {
                            var hits = byName[pName] || [];
                            if (hits.length === 1) rec = hits[0];
                        }
                        if (!rec) return;
                        appliedCount++;

                        Object.keys(profile.fields || {}).forEach(function (key) {
                            if (profile.fields[key]) { rec[key] = profile.fields[key]; teacherChanged = true; }
                        });
                        if (rec.phone) {
                            var phoneParts = String(rec.phone).split('/');
                            rec.phone = phoneParts.shift().trim();
                            rec.phone2 = phoneParts.join('/').trim();
                        }
                        if (profile.fields && profile.fields.highestEducation) rec.education = profile.fields.highestEducation;
                        if (profile.fields && profile.fields.highestDegree) rec.degree = profile.fields.highestDegree;
                        if (profile.fields && profile.fields.teachingSubject) rec.subject = profile.fields.teachingSubject;
                        if (profile.fields && profile.fields.appointmentDate) rec.appointmentDate = profile.fields.appointmentDate;
                        if (profile.photo) { rec.photo = profile.photo; teacherChanged = true; }

                        (profile.resumes || []).forEach(function (item) {
                            var key = resumeKey(rec.id, item);
                            if (resumeKeys[key]) return; // 同一条履历不重复插入
                            resumeKeys[key] = true;
                            resumes.push({
                                id: SJ.Utils.genId('RS'),
                                ownerType: 'teacher',
                                ownerId: rec.id,
                                type: item.type,
                                title: item.title || '',
                                org: item.org || '',
                                remark: item.remark || '',
                                startDate: item.startDate || '',
                                endDate: item.endDate || '',
                                certificate: item.certificate || '',
                                level: item.level || '',
                                awardDate: item.awardDate || '',
                                createTime: SJ.Utils.today(),
                                term: currentTerm
                            });
                            resumesChanged = true;
                        });
                    });

                    if (teacherChanged) SJ.Dao.save(SJ.KEYS.TEACHERS, all);
                    if (resumesChanged) SJ.Dao.save(SJ.KEYS.RESUMES, resumes);
                    return appliedCount;
                }

                // 落库 + 汇总提示（applyUpdates=false 时只新增不更新）
                function tFinishImport(applyUpdates) {
                    var tUpdated = 0, tUpdatedFields = 0;
                    var targetIds = null;
                    if (applyUpdates) {
                        tUpdates.forEach(function (u) {
                            applyImportDiffs(u.rec, u.diffs);
                            // 离职状态变化：勾选离职补默认当天日期，取消离职清空日期
                            if (u.diffs.some(function (d) { return d.key === 'resign'; })) {
                                u.rec.resignDate = u.rec.resign ? (u.rec.resignDate || SJ.Utils.today()) : '';
                            }
                            tUpdated++;
                            tUpdatedFields += u.diffs.length;
                        });
                        SJ.Dao.save(SJ.KEYS.TEACHERS, globalAllTeachers.concat(tToAdd));
                    } else if (tToAdd.length > 0) {
                        SJ.Dao.save(SJ.KEYS.TEACHERS, SJ.Dao.list(SJ.KEYS.TEACHERS).concat(tToAdd));
                        // 「仅新增，不更新已有人员」：简历只合并到本次新增的教师
                        targetIds = {};
                        tToAdd.forEach(function (t) { targetIds[t.id] = true; });
                    }
                    profilesPromise.then(function (profileList) {
                        var profileCount = applyTeacherProfiles(profileList, targetIds);
                        function showTResult() {
                            var tMsg = '导入完成（学期：' + currentTerm + '）：更新 ' + tUpdated + ' 条（' + tUpdatedFields + ' 处内容），新增 ' + tSuccess + ' 条，无变化 ' + tNoChange + ' 条，跳过 ' + tSkip + ' 条。';
                            if (profileCount > 0) tMsg += '\n已导入 ' + profileCount + ' 张简历/照片。';
                            if (tSuccess > 0) {
                                tMsg += '\n  其中：在籍(复用历史工号) ' + tReusedCount + ' 人，新入籍(分配新工号) ' + tNewCount + ' 人';
                                if (tNewList.length > 0) {
                                    tMsg += '\n\n新入籍教职工明细：\n' + tNewList.join('\n');
                                }
                                if (tReusedList.length > 0 && tReusedCount <= 50) {
                                    tMsg += '\n\n在籍教职工明细：\n' + tReusedList.join('\n');
                                }
                            }
                            if (tErrors.length > 0) tMsg += '\n\n跳过明细：\n' + tErrors.join('\n');
                            // 学期已切换时，等用户看完结果再刷新，避免提示被刷新冲掉
                            if (termSwitched) {
                                SJ.Utils.alert(tMsg, 'success', function () { location.reload(); });
                                return;
                            }
                            SJ.Utils.alert(tMsg);
                            renderTableAndStat();
                            renderSide();
                        }
                        // 等待大容量存储实际落盘后再提示完成
                        if (SJ.Store && typeof SJ.Store.flush === 'function') {
                            SJ.Store.flush().then(function (ok) {
                                if (ok === false) {
                                    SJ.Utils.alert('警告：本次导入数据未能确认写入本地存储，请不要关闭系统，并尽快导出数据备份后重试导入！');
                                }
                                showTResult();
                            });
                        } else {
                            showTResult();
                        }
                    });
                }

                // 先汇总校验结果，确认后才落库；errors 非空时 importConfirm 会禁用「确定」，整份文件不写入
                var tSplit = splitImportIssues(tErrors);
                var tHasReview = tUpdates.length > 0;
                SJ.Utils.importConfirm({
                    title: '教职工名册导入确认',
                    summary: '本次教职工名册（学期：' + SJ.Utils.escape(currentTerm) + '）共 <b>' + rows.length + '</b> 行：' +
                        '新增 <b>' + tToAdd.length + '</b> 人，更新 <b>' + tUpdates.length + '</b> 人，' +
                        '无变化 <b>' + tNoChange + '</b> 人，跳过 <b>' + tSkip + '</b> 行。' +
                        (tHasReview ? '<br><span class="text-muted">这一步还没有写入任何数据</span>；点下一步会逐人、逐字段列出「原内容 → 新内容」，勾选确认后才真正写入。' : ''),
                    errors: tSplit.errors,
                    warnings: tSplit.warnings,
                    okText: tHasReview ? '下一步：查看逐人明细' : '确认导入',
                    onConfirm: function () {
                        if (tUpdates.length) {
                            showImportReview('教职工', tUpdates,
                                { noChange: tNoChange, addCount: tToAdd.length, errorCount: tSkip },
                                function (action) {
                                    if (action === 'cancel') {
                                        if (termSwitched) location.reload();
                                        return;
                                    }
                                    tFinishImport(action === 'apply');
                                });
                        } else {
                            tFinishImport(false);
                        }
                    },
                    onCancel: function () {
                        if (termSwitched) location.reload();
                    }
                });
                return;
            }

            // ====== 学生导入分支 ======
            // 交叉校验：检测是否误导入了教职工名册
            // 学生特有字段（教职工名册绝不会有）：学籍号/住校情况/入学时间/年级/班级
            // 注意：guardianName/guardianPhone 不能用，因为 STUDENT_IMPORT_MAP 把教职工的"联系电话"映射成 guardianPhone
            var _stuFields = ['studentNo', 'boarder', 'enrollDate', 'gradeName', 'className'];
            var _hasStuField = false;
            for (var _i2 = 0; _i2 < rows.length; _i2++) {
                for (var _j2 = 0; _j2 < _stuFields.length; _j2++) {
                    if (rows[_i2][_stuFields[_j2]]) { _hasStuField = true; break; }
                }
                if (_hasStuField) break;
            }
            if (!_hasStuField) {
                SJ.Utils.alert('未检测到学生字段，该文件可能是教职工名册，请切换模式');
                return;
            }
            // 学期以文件名为准：与当前学期不一致时自动切换
            applyFileTerm();
            // 确保当前学期存在默认年级：恢复系统或新建学期后年级可能为空，
            // 若不补齐，导入会逐行提示"年级不存在"而全部跳过
            if (typeof SJ.ensureDefaultGrades === 'function') SJ.ensureDefaultGrades(currentTerm);
            // ① 当前学期集合：用于"同学期是否已录入同一人"判定（命中=跳过）
            var students = SJ.Dao.listByTerm(SJ.KEYS.STUDENTS, currentTerm);
            var grades = SJ.Dao.listByTerm(SJ.KEYS.GRADES, currentTerm);
            var classes = SJ.Dao.listByTerm(SJ.KEYS.CLASSES, currentTerm);
            // 名称->ID 映射
            var gradeByName = {}, classByName = {};
            grades.forEach(function (g) { gradeByName[g.name] = g.id; });
            classes.forEach(function (c) {
                var key = (c.gradeId || '') + '|' + c.name;
                classByName[key] = c.id;
            });

            // 构建 gradeId→gradeName 映射（findClassId 中使用）
            var gm = {};
            grades.forEach(function (g) { gm[g.id] = g.name; });

            // 查重：当前学期学生的多维度查找表
            var existStudentNos = {};
            var existNameGradeClass = {};
            var existIdentity = {};       // 完整身份键（姓名+性别+籍贯+民族+出生日期+家庭地址+监护人+联系电话+入学时间+年级+班级）
            students.forEach(function (s) {
                if (s.studentNo) existStudentNos[s.studentNo] = true;
                var _nm = $.trim(s.name || '');
                var _gd = $.trim(s.gender || '');
                var _bd = $.trim(s.birthday || '');
                var _np = SJ.Utils.normalizeNativePlace(s.nativePlace);
                var _et = $.trim(s.ethnicity || '');
                var _ha = $.trim(s.householdAddress || '');
                var _gn = $.trim(s.guardianName || '');
                var _gp = $.trim(s.guardianPhone || '');
                var _ed = $.trim(s.enrollDate || '');
                var nk = _nm + '|' + (s.gradeId || '') + '|' + (s.classId || '');
                existNameGradeClass[nk] = true;
                // 完整身份键：所有核心身份字段全部一致才视为同一人（避免同名同姓被误判）
                var fullKey = _nm + '|' + _gd + '|' + _np + '|' + _et + '|' + _bd + '|' + _ha + '|' + _gn + '|' + _gp + '|' + _ed + '|' + (s.gradeId || '') + '|' + (s.classId || '');
                existIdentity[fullKey] = true;
            });

            // ② 跨学期全局集合：用于识别同个人是否上学期已存在 → 复用旧学籍号（一人一籍终身不变）
            var globalAllStudents = SJ.Dao.list(SJ.KEYS.STUDENTS) || [];
            // 姓名+性别+生日 -> 学籍号列表（唯一命中才复用）
            var globalSIdentToNos = {};
            // 学籍号 -> true  （用于用户在 Excel 里填了学籍号时反查，若已在全校使用则复用旧号）
            var globalSNoExists = {};
            // ③ 当前学期档案查找（对象引用取自 globalAllStudents，更新后随全局数组一并保存）
            var curSByNo = {};        // 学籍号 -> 当前学期记录
            var curSByIdentHits = {}; // 姓名|性别|生日 -> [当前学期记录]
            globalAllStudents.forEach(function (s) {
                var _n = $.trim(s.name || '');
                var _g = $.trim(s.gender || '');
                var _b = $.trim(s.birthday || '');
                if (_n && _g && _b && s.studentNo) {
                    var k = _n + '|' + _g + '|' + _b;
                    globalSIdentToNos[k] = globalSIdentToNos[k] || [];
                    globalSIdentToNos[k].push(s.studentNo);
                }
                if (s.studentNo) globalSNoExists[s.studentNo] = true;
                if (s.term === currentTerm) {
                    if (s.studentNo) curSByNo[s.studentNo] = s;
                    if (_n && _g && _b) {
                        (curSByIdentHits[k] = curSByIdentHits[k] || []).push(s);
                    }
                }
            });
            var sUpdates = []; // 命中当前学期且有字段差异的待更新记录
            var sNoChange = 0; // 命中当前学期且无任何差异
            var sBatchMatchedIds = {}; // 本批次已命中更新的档案 ID（防止同一人多行重复更新）
            // 班级 ID -> 班级名（更新预览展示原年级班级用）
            var classIdName = {};
            classes.forEach(function (c) { classIdName[c.id] = c.name; });

            // 列出系统中所有可用班级（用于错误提示和模糊匹配）
            var availableClassNames = classes.map(function (c) { return c.name; });
            var classListByGrade = {};
            classes.forEach(function (c) {
                if (!classListByGrade[c.gradeId]) classListByGrade[c.gradeId] = [];
                classListByGrade[c.gradeId].push({ id: c.id, name: c.name });
            });

            // 模糊匹配班级：先年级内精确→年级内模糊→全局精确→全局模糊
            function findClassId(className, gradeId) {
                var trimmed = $.trim(className);
                if (!trimmed) return null;
                // 1. 年级内精确匹配（最可靠）
                if (gradeId && classListByGrade[gradeId]) {
                    var candidates = classListByGrade[gradeId];
                    for (var i = 0; i < candidates.length; i++) {
                        if (candidates[i].name === trimmed) return candidates[i].id;
                    }
                }
                // 2. 年级内模糊匹配（含去年级前缀匹配）
                if (gradeId && classListByGrade[gradeId]) {
                    var candidates2 = classListByGrade[gradeId];
                    var gradeName = (gm && gm[gradeId]) || '';
                    // 2a. 去年级前缀后精确匹配
                    for (var i = 0; i < candidates2.length; i++) {
                        var cn = candidates2[i].name;
                        var stripped = gradeName && cn.indexOf(gradeName) === 0 ? cn.substring(gradeName.length) : cn;
                        if (stripped === trimmed) return candidates2[i].id;
                    }
                }
                // 3. 复合键精确匹配（gradeId|className）
                if (gradeId) {
                    var compositeKey = gradeId + '|' + trimmed;
                    if (classByName[compositeKey]) return classByName[compositeKey];
                }
                // 4. 同年级严格匹配：在所有班级中找年级一致 + 班级名精确的
                //    （不再做跨年级模糊匹配，防止"2班"错配到"1班"）
                if (gradeId) {
                    for (var ci = 0; ci < classes.length; ci++) {
                        if (classes[ci].gradeId === gradeId && classes[ci].name === trimmed) {
                            return classes[ci].id;
                        }
                    }
                }
                return null;
            }

            // Excel 日期单元格可能是数字序列号或各种格式文本，统一转为 YYYY-MM-DD
            function formatDateCell(val) {
                if (!val && val !== 0) return '';
                if (typeof val === 'number') {
                    var d = new Date(Math.round((val - 25569) * 86400 * 1000));
                    var m = ('0' + (d.getUTCMonth() + 1)).slice(-2);
                    var day = ('0' + d.getUTCDate()).slice(-2);
                    return d.getUTCFullYear() + '-' + m + '-' + day;
                }
                var str = String(val).trim();
                // 尝试匹配中文日期格式：2019年10月21日 / 2019年10月 / 2019年
                var cnMatch = str.match(/(\d{4})年(\d{1,2})月(\d{1,2})日?/);
                if (cnMatch) {
                    var y = cnMatch[1];
                    var mo = ('0' + parseInt(cnMatch[2], 10)).slice(-2);
                    var da = cnMatch[3] ? ('0' + parseInt(cnMatch[3], 10)).slice(-2) : '01';
                    return y + '-' + mo + '-' + da;
                }
                // 尝试匹配其他常见格式：2019-10-21 / 2019/10/21 / 2019.10.21
                var otherMatch = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
                if (otherMatch) {
                    return otherMatch[1] + '-' + ('0' + parseInt(otherMatch[2], 10)).slice(-2) + '-' + ('0' + parseInt(otherMatch[3], 10)).slice(-2);
                }
                return str;
            }

            var successCount = 0, skipCount = 0, errorRows = [];
            var reusedCount = 0, newCount = 0; // 在籍/新入籍计数
            var newStudentList = []; // 新入籍学生名单
            var reusedStudentList = []; // 在籍学生名单
            var toAdd = [];
            var batchNos = {};              // 本批次内已生成的学籍号
            var batchNameGradeClass = {};   // 本批次内已添加的 姓名|年级|班级 组合
            var batchIdentity = {};         // 本批次内已添加的完整身份（姓名+性别+籍贯+民族+出生日期+家庭地址+监护人+联系电话+入学时间+年级+班级）

            // 辅助：把日期（支持中文/横杠/点号/斜杠）解析成 Date；返回 null 表示解析失败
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

            // 预计算全校 L+8位日期+序号 格式的最大全局序号
            // 注意：学籍号全校全局连续，不按学期重置 → 必须扫描所有学期的学生
            var maxSeq = 0;
            globalAllStudents.forEach(function (s) {
                var no = s.studentNo || '';
                if (/^L\d{8}\d+$/.test(no)) {
                    var seq = parseInt(no.substring(9), 10);
                    if (!isNaN(seq) && seq > maxSeq) maxSeq = seq;
                }
            });

            // 导入基准时间戳：批次内按行号递增
            var importBaseTime = Date.now();
            // 退宿数据（学杂费管理）与本次导入需登记退宿的新学生
            var dormExitMap = getDormExitMap();
            var newDormIds = [];

            rows.forEach(function (r, idx) {
                var name = $.trim(r.name);
                if (!name) { errorRows.push('第' + (idx + 2) + '行：姓名为空，已跳过'); skipCount++; return; }
                var gradeName = $.trim(r.gradeName);
                var className = $.trim(r.className);
                if (!gradeName) { errorRows.push('第' + (idx + 2) + '行：年级信息缺失，已跳过'); skipCount++; return; }
                if (!className) { errorRows.push('第' + (idx + 2) + '行：班级信息缺失，已跳过'); skipCount++; return; }
                var gradeId = gradeByName[gradeName];
                if (!gradeId) { errorRows.push('第' + (idx + 2) + '行：年级"' + gradeName + '"不存在，已跳过'); skipCount++; return; }
                var classId = findClassId(className, gradeId);
                var importedHeadTeacher = $.trim(r.headTeacher || '');
                if (!classId) {
                    // 班级不存在时自动创建（与名册页 findOrCreateClassId 行为一致）
                    var newClass = {
                        id: SJ.Utils.genId('C'),
                        gradeId: gradeId,
                        name: className,
                        headTeacher: importedHeadTeacher,
                        createTime: SJ.SCHOOL_START_DATE,
                        term: currentTerm
                    };
                    classes.push(newClass);
                    var newKey = gradeId + '|' + className;
                    classByName[newKey] = newClass.id;
                    classListByGrade[gradeId] = classListByGrade[gradeId] || [];
                    classListByGrade[gradeId].push({ id: newClass.id, name: className });
                    availableClassNames.push(className);
                    classIdName[newClass.id] = className;
                    classId = newClass.id;
                } else if (importedHeadTeacher) {
                    // 班级已存在但班主任为空时，用导入的班主任覆盖
                    var existingClass = classes.filter(function (c) { return c.id === classId; })[0];
                    if (existingClass && (!existingClass.headTeacher || existingClass.headTeacher === '未设置')) {
                        existingClass.headTeacher = importedHeadTeacher;
                    }
                }

                // 自动修正班级名：去掉年级前缀（如"一年级1班"→"1班"）
                var matchedClass = classes.filter(function (c) { return c.id === classId; })[0];
                if (matchedClass && gradeName && matchedClass.name.indexOf(gradeName) === 0) {
                    var fixedName = matchedClass.name.substring(gradeName.length);
                    if (fixedName && fixedName !== matchedClass.name) {
                        // 用复合键更新 classByName
                        var oldKey = gradeId + '|' + matchedClass.name;
                        var newKey2 = gradeId + '|' + fixedName;
                        delete classByName[oldKey];
                        classByName[newKey2] = classId;
                        matchedClass.name = fixedName;
                        classIdName[classId] = fixedName;
                        classListByGrade[gradeId] = classListByGrade[gradeId] || [];
                        for (var ci = 0; ci < classListByGrade[gradeId].length; ci++) {
                            if (classListByGrade[gradeId][ci].id === classId) {
                                classListByGrade[gradeId][ci].name = fixedName;
                                break;
                            }
                        }
                    }
                }

                // ====== 提取身份字段 ======
                var excelStudentNo = $.trim(r.studentNo);
                var excelGender = $.trim(r.gender) || '男';
                var excelBirthday = formatDateCell(r.birthday);
                var excelNativePlace = SJ.Utils.normalizeNativePlace(r.nativePlace) || '';
                var excelEthnicity = $.trim(r.ethnicity) || '';
                var excelHouseholdAddress = $.trim(r.householdAddress) || '';
                var excelGuardianName = $.trim(r.guardianName) || '';
                var excelGuardianPhone = $.trim(r.guardianPhone) || '';
                var excelEnrollDate = formatDateCell(r.enrollDate) || '';
                var nameKey = name + '|' + gradeId + '|' + classId;
                // 完整身份键：所有核心身份字段全部一致才视为同一人（避免同名同姓被误判）
                // 包含：姓名+性别+籍贯+民族+出生日期+家庭地址+监护人+联系电话+入学时间+年级+班级
                var identityKey = name + '|' + excelGender + '|' + excelNativePlace + '|' + excelEthnicity + '|' + excelBirthday + '|' + excelHouseholdAddress + '|' + excelGuardianName + '|' + excelGuardianPhone + '|' + excelEnrollDate + '|' + gradeId + '|' + classId;

                // ====== 第0组：命中当前学期已有档案 → 逐字段对比，按变更更新而非跳过 ======
                var sExistRec = null;
                if (excelStudentNo && curSByNo[excelStudentNo]) sExistRec = curSByNo[excelStudentNo];
                if (!sExistRec && excelBirthday) {
                    var _sh = curSByIdentHits[name + '|' + excelGender + '|' + excelBirthday] || [];
                    if (_sh.length === 1) sExistRec = _sh[0];
                }
                if (sExistRec) {
                    if (sBatchMatchedIds[sExistRec.id]) {
                        errorRows.push('第' + (idx + 2) + '行：本批次中 ' + name + '（' + (sExistRec.studentNo || '') + '）出现多行，仅按第一行处理，该行已跳过');
                        skipCount++; return;
                    }
                    sBatchMatchedIds[sExistRec.id] = true;
                    var sDiffs = buildStudentImportDiffs(sExistRec, r, {
                        gradeId: gradeId, classId: classId,
                        gradeName: gradeName, className: className,
                        gm: gm, cm: classIdName, fmtDate: formatDateCell, dormExitMap: dormExitMap
                    });
                    var sWarn = '';
                    if (excelStudentNo && sExistRec.studentNo && excelStudentNo !== sExistRec.studentNo) {
                        sWarn = 'Excel 填写学籍号 ' + excelStudentNo + ' 与系统学籍号 ' + sExistRec.studentNo + ' 不一致，已按「一人一籍」以系统学籍号为准';
                    }
                    if (sDiffs.length) {
                        sUpdates.push({ rec: sExistRec, name: name, noText: '学籍号 ' + (sExistRec.studentNo || ''), line: idx + 2, diffs: sDiffs, warn: sWarn });
                    } else {
                        sNoChange++;
                        if (sWarn) errorRows.push('第' + (idx + 2) + '行：⚠ ' + name + ' ' + sWarn + '（其余信息无变化）');
                    }
                    return;
                }

                // ====== 第1组：当前学期查重（同学期不能有两份同一人 → 跳过） ======
                // 查重依据：学籍号 > 完整身份键（所有核心字段全部一致） > 姓名+年级+班级
                if (excelStudentNo) {
                    if (existStudentNos[excelStudentNo]) {
                        errorRows.push('第' + (idx + 2) + '行：当前学期学籍号 ' + excelStudentNo + ' 已存在（' + name + '），已跳过');
                        skipCount++; return;
                    }
                    if (batchNos[excelStudentNo]) {
                        errorRows.push('第' + (idx + 2) + '行：本批次中学籍号 ' + excelStudentNo + ' 重复（' + name + '），已跳过');
                        skipCount++; return;
                    }
                }
                // 完整身份键查重：所有核心身份字段全部一致才视为同一人（同名同姓但其他字段不同则不判重）
                if (existIdentity[identityKey]) {
                    errorRows.push('第' + (idx + 2) + '行：当前学期已存在完全相同的身份记录（姓名/性别/籍贯/民族/出生日期/家庭地址/监护人/联系电话/入学时间/年级/班级 全部一致），已跳过');
                    skipCount++; return;
                }
                if (batchIdentity[identityKey]) {
                    errorRows.push('第' + (idx + 2) + '行：本批次中存在完全相同的身份记录（姓名/性别/籍贯/民族/出生日期/家庭地址/监护人/联系电话/入学时间/年级/班级 全部一致），已跳过');
                    skipCount++; return;
                }
                // 姓名+年级+班级 当前学期查重（同一班级同名视为重复录入）
                if (existNameGradeClass[nameKey]) {
                    errorRows.push('第' + (idx + 2) + '行：当前学期："' + name + '" 在 ' + gradeName + className + ' 已存在，已跳过');
                    skipCount++; return;
                }
                if (batchNameGradeClass[nameKey]) {
                    errorRows.push('第' + (idx + 2) + '行：本批次中"' + name + '" 在 ' + gradeName + className + ' 重复，已跳过');
                    skipCount++; return;
                }

                // ====== 第2组：跨学期命中同一人 → 复用旧学籍号（一人一籍终身不变） ======
                // 命中规则：学籍号直查 > 多字段加权匹配（统一工具）
                var reusedSNo = null;
                // A: 用户填了学籍号 & 全校已有该号
                if (excelStudentNo && globalSNoExists[excelStudentNo]) {
                    reusedSNo = excelStudentNo;
                }
                // B: 用统一身份匹配（多字段加权 + 按学籍号去重判唯一）
                if (!reusedSNo) {
                    reusedSNo = SJ.Utils.findExistingStudentNo({
                        name: name,
                        gender: excelGender,
                        birthday: excelBirthday,
                        enrollDate: formatDateCell(r.enrollDate) || '',
                        nativePlace: SJ.Utils.normalizeNativePlace(r.nativePlace) || '',
                        ethnicity: $.trim(r.ethnicity) || '',
                        guardianName: $.trim(r.guardianName) || ''
                    });
                }

                // ====== 第3组：生成/定最终学籍号 ======
                // 规则：文件里填了学籍号 → 直接采用（不再查询/重编）；文件留空 → 复用历史号或新发号
                var finalNo;
                var finalEnrollDate = formatDateCell(r.enrollDate) || SJ.Utils.today();
                if (excelStudentNo) {
                    finalNo = excelStudentNo;
                    if (globalSNoExists[excelStudentNo]) {
                        reusedCount++; // 在籍：与系统历史学籍号一致
                        reusedStudentList.push(name + '（' + gradeName + className + '，学籍号 ' + finalNo + '）');
                    } else {
                        // 采用系统里原本没有的学籍号：同步抬高全局序号，避免后续新号与之重复
                        var _adoptM = /^L\d{8}(\d+)$/.exec(excelStudentNo);
                        if (_adoptM) {
                            var _adoptSeq = parseInt(_adoptM[1], 10);
                            if (!isNaN(_adoptSeq) && _adoptSeq > maxSeq) maxSeq = _adoptSeq;
                        }
                        newCount++; // 新入籍：采用文件中的学籍号
                        newStudentList.push(name + '（' + gradeName + className + '，学籍号 ' + finalNo + '）');
                    }
                    // 提示：该人历史学籍号与文件里的不一致（仍按文件采用）
                    if (reusedSNo && reusedSNo !== excelStudentNo) {
                        errorRows.push('第' + (idx + 2) + '行：⚠ 该学生（姓名"' + name + '"）在系统中已有学籍号 ' + reusedSNo + '，本次按文件填写的学籍号 ' + excelStudentNo + ' 采用');
                    }
                } else if (reusedSNo) {
                    finalNo = reusedSNo;
                    reusedCount++; // 在籍：复用历史学籍号
                    reusedStudentList.push(name + '（' + gradeName + className + '，学籍号 ' + finalNo + '）');
                    // 注意：复学号不占 maxSeq（旧人，不是全校新来的第X号）
                } else {
                    // 真正的新学生：发新学籍号
                    var enrollDateObj = parseDateStr(finalEnrollDate);
                    if (!enrollDateObj) enrollDateObj = new Date();
                    var ymd = enrollDateObj.getFullYear() + ('0' + (enrollDateObj.getMonth() + 1)).slice(-2) + ('0' + enrollDateObj.getDate()).slice(-2);
                    maxSeq += 1;
                    var seqStr = '' + maxSeq;
                    if (seqStr.length < 2) seqStr = '0' + seqStr;
                    finalNo = 'L' + ymd + seqStr;
                    newCount++; // 新入籍：分配新学籍号
                    newStudentList.push(name + '（' + gradeName + className + '，学籍号 ' + finalNo + '）');
                    // 相似姓名去重提示：同班级/同年级存在姓名相似的学生，可能是重复录入
                    var _simClsStu = students.filter(function (s) { return s.classId === classId; });
                    var _simStu = SJ.Utils.findSimilarNames(name, _simClsStu, { threshold: 0.6, topN: 3 });
                    if (_simStu.length === 0) {
                        var _simGrStu = students.filter(function (s) { return s.gradeId === gradeId; });
                        _simStu = SJ.Utils.findSimilarNames(name, _simGrStu, { threshold: 0.6, topN: 3 });
                    }
                    if (_simStu.length > 0) {
                        var _simNames = _simStu.map(function (c) {
                            var _sc = c.item, _sg = '', _sn2 = '';
                            if (_sc) {
                                var _g = grades.find(function (x) { return x.id === _sc.gradeId; });
                                var _cl = classes.find(function (x) { return x.id === _sc.classId; });
                                _sg = _g ? _g.name : ''; _sn2 = _cl ? _cl.name : '';
                            }
                            return c.name + '（' + _sg + _sn2 + '，' + Math.round(c.similarity * 100) + '%）';
                        }).join('、');
                        errorRows.push('第' + (idx + 2) + '行：⚠ 新学生 "' + name + '" 与系统内已有学生姓名相似：' + _simNames + '，请确认是否为同一人（如为同一人请修改 Excel 姓名后重新导入）');
                    }
                }

                // 最终学籍号如果在当前学期或本批次内已占用（极端兜底），跳过
                if (existStudentNos[finalNo]) {
                    errorRows.push('第' + (idx + 2) + '行：最终学籍号 ' + finalNo + ' 在当前学期已存在，已跳过');
                    skipCount++; return;
                }
                if (batchNos[finalNo]) {
                    errorRows.push('第' + (idx + 2) + '行：最终学籍号 ' + finalNo + ' 在本批次中重复，已跳过');
                    skipCount++; return;
                }

                // 记录本批次已占用的所有查重标识
                batchNos[finalNo] = true;
                if (excelStudentNo) batchNos[excelStudentNo] = true;
                batchNameGradeClass[nameKey] = true;
                batchIdentity[identityKey] = true;

                var _piAdd = irStudentDropout(r.remark, r._rawNote);
                // 住宿情况：Excel 填了按值归一化；未填时从「类型」末尾的「· 住校 / · 走读 / · 走读（一餐） / · 走读（两餐）」识别提取
                var boarderVal = irBoarderStore($.trim(r.boarder)) || irBoarderFromType(_piAdd.remark);
                var _newSid = SJ.Utils.genId('S');
                toAdd.push({
                    id: _newSid,
                    studentNo: finalNo,
                    name: name,
                    gender: $.trim(r.gender) || '男',
                    birthday: formatDateCell(r.birthday),
                    nativePlace: SJ.Utils.normalizeNativePlace(r.nativePlace),
                    ethnicity: $.trim(r.ethnicity),
                    boarder: boarderVal,
                    householdAddress: $.trim(r.householdAddress),
                    address: $.trim(r.address),
                    guardianName: $.trim(r.guardianName),
                    guardianPhone: $.trim(r.guardianPhone),
                    enrollDate: finalEnrollDate,
                    remark: _piAdd.remark,
                    position: _piAdd.note || '',
                    dropout: _piAdd.dropout,
                    dropoutDate: _piAdd.dropout ? SJ.Utils.today() : '',
                    gradeId: gradeId,
                    classId: classId,
                    createTime: importBaseTime + idx,
                    term: currentTerm
                });
                if (_piAdd.dorm) newDormIds.push(_newSid);
                successCount++;
            });

            // 落库 + 汇总提示（applyUpdates=false 时只新增不更新；'cancel' 时不做任何写入）
            function sFinishImport(applyUpdates) {
                var sUpdated = 0, sUpdatedFields = 0;
                var dormUpdateIds = [];
                if (applyUpdates) {
                    sUpdates.forEach(function (u) {
                        var _oldNo = u.rec.studentNo;
                        applyImportDiffs(u.rec, u.diffs);
                        // 退学状态变化：勾选退学补默认当天日期，取消退学清空日期
                        if (u.diffs.some(function (d) { return d.key === 'dropout'; })) {
                            u.rec.dropoutDate = u.rec.dropout ? (u.rec.dropoutDate || SJ.Utils.today()) : '';
                        }
                        // 退宿：Excel 备注含「退宿」且系统原无退宿记录 → 导入后写入收费记录
                        if (u.diffs.some(function (d) { return d.key === '__dorm__'; })) dormUpdateIds.push(u.rec.id);
                        // 学籍号变更（入学日期联动）→ 全校跨学期同号记录同步更新，保持「一人一籍」
                        if (_oldNo && u.rec.studentNo && u.rec.studentNo !== _oldNo) {
                            globalAllStudents.forEach(function (x) {
                                if (x.studentNo === _oldNo) x.studentNo = u.rec.studentNo;
                            });
                        }
                        sUpdated++;
                        sUpdatedFields += u.diffs.length;
                    });
                    SJ.Dao.save(SJ.KEYS.STUDENTS, globalAllStudents.concat(toAdd));
                } else if (toAdd.length > 0) {
                    SJ.Dao.save(SJ.KEYS.STUDENTS, SJ.Dao.list(SJ.KEYS.STUDENTS).concat(toAdd));
                }
                // 导入登记的退宿：写入学杂费记录（更新学生 + 新增学生）
                applyDormExitFlags(
                    dormUpdateIds.concat(newDormIds).map(function (sid) { return { studentId: sid }; })
                );
                // 保存可能被修正的班级名（去掉年级前缀）/ 更新时的调班结果
                // 注意：classes 变量仅包含当前学期的班级，必须保留其他学期的班级数据，
                // 否则会覆盖历史学期班级记录，导致切换回旧学期时班级全部显示为 '-'
                var otherTermClasses = SJ.Dao.list(SJ.KEYS.CLASSES).filter(function (c) { return c.term !== currentTerm; });
                SJ.Dao.save(SJ.KEYS.CLASSES, otherTermClasses.concat(classes));
                // 清理当前学期中无学生引用的残留班级
                if (typeof SJ.cleanupOrphanedClasses === 'function') SJ.cleanupOrphanedClasses(currentTerm);

                function showResult() {
                    var msg = '导入完成（学期：' + currentTerm + '）：更新 ' + sUpdated + ' 条（' + sUpdatedFields + ' 处内容），新增 ' + successCount + ' 条，无变化 ' + sNoChange + ' 条，跳过 ' + skipCount + ' 条。';
                    if (successCount > 0) {
                        msg += '\n  其中：在籍(复用历史学籍号) ' + reusedCount + ' 人，新入籍(分配新学籍号) ' + newCount + ' 人';
                        if (newStudentList.length > 0) {
                            msg += '\n\n新入籍学生明细：\n' + newStudentList.join('\n');
                        }
                        if (reusedStudentList.length > 0 && reusedCount <= 50) {
                            msg += '\n\n在籍学生明细：\n' + reusedStudentList.join('\n');
                        }
                    }
                    if (errorRows.length > 0) msg += '\n\n跳过明细：\n' + errorRows.join('\n');
                    // 学期已切换时，等用户看完结果再刷新，避免提示被刷新冲掉
                    if (termSwitched) {
                        SJ.Utils.alert(msg, 'success', function () { location.reload(); });
                        return;
                    }
                    SJ.Utils.alert(msg);
                    renderTableAndStat();
                    renderSide();
                }
                // 等待大容量存储（IndexedDB）实际落盘后再提示"导入完成"，
                // 避免历史上 localStorage 超限时"提示成功但数据没存上"
                if (SJ.Store && typeof SJ.Store.flush === 'function') {
                    SJ.Store.flush().then(function (ok) {
                        if (ok === false) {
                            SJ.Utils.alert('警告：本次导入数据未能确认写入本地存储，请不要关闭系统，并尽快导出数据备份后重试导入！');
                        }
                        showResult();
                    });
                } else {
                    showResult();
                }
            }

            // 先汇总校验结果，确认后才落库；errors 非空时整份文件一条都不写入
            var sSplit = splitImportIssues(errorRows);
            var sHasReview = sUpdates.length > 0;
            SJ.Utils.importConfirm({
                title: '学生名册导入确认',
                summary: '本次学生名册（学期：' + SJ.Utils.escape(currentTerm) + '）共 <b>' + rows.length + '</b> 行：' +
                    '新增 <b>' + toAdd.length + '</b> 人，更新 <b>' + sUpdates.length + '</b> 人，' +
                    '无变化 <b>' + sNoChange + '</b> 人，跳过 <b>' + skipCount + '</b> 行。' +
                    (sHasReview ? '<br><span class="text-muted">这一步还没有写入任何数据</span>；点下一步会逐人、逐字段列出「原内容 → 新内容」，勾选确认后才真正写入。' : ''),
                errors: sSplit.errors,
                warnings: sSplit.warnings,
                okText: sHasReview ? '下一步：查看逐人明细' : '确认导入',
                onConfirm: function () {
                    if (sUpdates.length) {
                        showImportReview('学生', sUpdates,
                            { noChange: sNoChange, addCount: toAdd.length, errorCount: skipCount },
                            function (action) {
                                if (action === 'cancel') {
                                    if (termSwitched) location.reload();
                                    return;
                                }
                                sFinishImport(action === 'apply');
                            });
                    } else {
                        sFinishImport(false);
                    }
                },
                onCancel: function () {
                    if (termSwitched) location.reload();
                }
            });
        }, importType === 'teacher' ? 'teacher' : ROSTER_STUDENT_IMPORT_MAP);
    });

    // 全体教职工履历（按 ownerType/ownerId 读取全部履历，不按学期过滤）
    function getTeacherResumesMap() {
        var map = {};
        (SJ.Dao.list(SJ.KEYS.RESUMES) || []).forEach(function (r) {
            if (r.ownerType !== 'teacher') return;
            var ownerId = r.ownerId || r.teacherId;
            if (!ownerId) return;
            if (!map[ownerId]) map[ownerId] = [];
            map[ownerId].push(r);
        });
        return map;
    }

    // ========== Excel / Word 导出 ==========
    // 导出前补证件照：档案里有 photo 用档案，没有则按姓名到数据中心证件照目录取（同名 .JPG/.jpg/.png）
    // 名册「带简历表」导出必须走这一步，否则没手工导入过照片的人，导出文件里照片位是空的
    function withExportPhotos(rows, kind) {
        return (rows || []).map(function (item) {
            if (!item || item.photo) return item;
            var url = SJ.Utils.photoForExport(item, kind, currentTerm);
            if (!url) return item;
            var copy = {};
            Object.keys(item).forEach(function (k) { copy[k] = item[k]; });
            copy.photo = url;
            return copy;
        });
    }

    $('#btn-export-excel').on('click', function () {
        var rows = getFiltered();
        if (!rows.length) { SJ.Utils.alert('系统暂无数据，不支持导出/清除', 'warning'); return; }
        var mode = $('#export-mode').val() || 'all';
        // 学期/范围解析（学生、教职工共用）
        var academicYear = '';
        var termLabel = '';
        if (currentTerm) {
            var yearMatch = currentTerm.match(/^(\d{4}-\d{4})/);
            if (yearMatch) academicYear = yearMatch[1];
            var termMatch = currentTerm.match(/(第一学期|第二学期)/);
            if (termMatch) termLabel = termMatch[1];
        }
        var scopeLabel = state.gradeId ? state.gradeId : '全校'; //教职工无班级/年级筛选，统一全校
        if (state.rosterType === 'student') {
            var grades = SJ.Dao.listByTerm(SJ.KEYS.GRADES, currentTerm);
            var classes = SJ.Dao.listByTerm(SJ.KEYS.CLASSES, currentTerm);
            var gm = {}, cm = {};
            grades.forEach(function (g) { gm[g.id] = g.name; });
            classes.forEach(function (c) { cm[c.id] = c.name; });
            rows = rows.map(function (s, i) { return { s: s, i: i }; }).sort(function (a, b) {
                var ga = SJ.Utils.gradeOrderByName(gm[a.s.gradeId] || '');
                var gb = SJ.Utils.gradeOrderByName(gm[b.s.gradeId] || '');
                if (ga !== gb) return ga - gb;
                var ca = a.s.classId ? parseInt(SJ.Utils.getClassCodeByName(cm[a.s.classId] || ''), 10) : 9999;
                var cb = b.s.classId ? parseInt(SJ.Utils.getClassCodeByName(cm[b.s.classId] || ''), 10) : 9999;
                if (ca !== cb) return ca - cb;
                return a.i - b.i;
            }).map(function (x) { return x.s; });
            var classInfo = state.classId ? cm[state.classId] : (state.gradeId ? gm[state.gradeId] + '（全部班级）' : '（全部年级/班级）');
            var classObj = state.classId ? classes.filter(function (c) { return c.id === state.classId; })[0] : null;
            var headTeacher = classObj ? (classObj.headTeacher || '未设置') : '-';
            var multiClass = !state.classId;
            var gradeLabel = state.gradeId ? gm[state.gradeId] : '全部';
            var singleGradeName = classObj ? (gm[classObj.gradeId] || '') : '';
            scopeLabel = multiClass ? (state.gradeId ? gm[state.gradeId] : '全校') : (cm[state.classId] || '');
            var dormExitMap = getDormExitMap();
            if (mode === 'byclass') {
                ExcelExport.exportStudentRosterByClass(rows, grades, classes, { academicYear: academicYear, termLabel: termLabel, dormExitMap: dormExitMap }, ExcelExport.makeFileName(currentTerm, '学生名册', '分班导出'));
            } else {
                var rosterOpts = { className: classInfo, headTeacher: headTeacher, grouped: false, multiClass: multiClass, gradeLabel: gradeLabel, gradeName: singleGradeName, academicYear: academicYear, termLabel: termLabel, scopeLabel: scopeLabel, dormExitMap: dormExitMap };
                // 综合（多班级）：按班级分组，每班前显示「班级 总人数/男/女/班主任」，全份仅一个标题、一份表头、一次合计与落款
                if (multiClass) {
                    rosterOpts.grouped = true;
                    rosterOpts.classStatsLine = true;
                }
                rows = withExportPhotos(rows, 'student');
                // 一次生成一个文件：第 1 表「学生名册」+ 每位学生一张「序号_姓名」详情表（基本信息+成绩，含证件照）
                ExcelExport.exportStudentProfileExcel(rows, grades, classes, {
                    mode: 'roster_split',
                    scores: SJ.Dao.listByTerm(SJ.KEYS.SCORES, currentTerm),
                    className: classInfo,
                    headTeacher: headTeacher,
                    grouped: rosterOpts.grouped,
                    multiClass: multiClass,
                    gradeLabel: gradeLabel,
                    gradeName: singleGradeName,
                    academicYear: academicYear,
                    termLabel: termLabel,
                    scopeLabel: scopeLabel,
                    dormExitMap: dormExitMap
                }, ExcelExport.makeFileName(currentTerm, '学生名册', '导出')).then(function (ok) {
                    if (!ok) SJ.Utils.alert('导出失败');
                });
            }
        } else {
            if (!rows.length) { SJ.Utils.alert('当前学期暂无可导出的教职工'); return; }
            rows = withExportPhotos(rows, 'teacher');
            // 一次生成一个文件：第 1 表「教职工名册」+ 每位教师一张「序号_姓名」简历表（含证件照）
            ExcelExport.exportTeacherProfileExcel(rows, {
                mode: 'roster_split',
                resumesMap: getTeacherResumesMap(),
                academicYear: academicYear,
                termLabel: termLabel,
                scopeLabel: scopeLabel,
                term: currentTerm,
                fileName: ExcelExport.makeFileName(currentTerm, '教职工名册', '导出')
            }).then(function (ok) {
                if (!ok) SJ.Utils.alert('导出失败');
            });
        }
    });
    // 只导名册：只导出名册一张表（教职工=不带简历，学生=不带学生详情）
    $('#btn-export-roster-only').on('click', function () {
        var rows = getFiltered();
        if (!rows.length) { SJ.Utils.alert('当前学期暂无可导出的数据'); return; }
        var academicYear = '', termLabel = '';
        if (currentTerm) {
            var ym = currentTerm.match(/^(\d{4}-\d{4})/);
            if (ym) academicYear = ym[1];
            var tm = currentTerm.match(/(第一学期|第二学期)/);
            if (tm) termLabel = tm[1];
        }
        if (state.rosterType === 'student') {
            var grades = SJ.Dao.listByTerm(SJ.KEYS.GRADES, currentTerm);
            var classes = SJ.Dao.listByTerm(SJ.KEYS.CLASSES, currentTerm);
            var gm = {}, cm = {};
            grades.forEach(function (g) { gm[g.id] = g.name; });
            classes.forEach(function (c) { cm[c.id] = c.name; });
            rows = rows.map(function (s, i) { return { s: s, i: i }; }).sort(function (a, b) {
                var ga = SJ.Utils.gradeOrderByName(gm[a.s.gradeId] || '');
                var gb = SJ.Utils.gradeOrderByName(gm[b.s.gradeId] || '');
                if (ga !== gb) return ga - gb;
                var ca = a.s.classId ? parseInt(SJ.Utils.getClassCodeByName(cm[a.s.classId] || ''), 10) : 9999;
                var cb = b.s.classId ? parseInt(SJ.Utils.getClassCodeByName(cm[b.s.classId] || ''), 10) : 9999;
                if (ca !== cb) return ca - cb;
                return a.i - b.i;
            }).map(function (x) { return x.s; });
            var classObj = state.classId ? classes.filter(function (c) { return c.id === state.classId; })[0] : null;
            var multiClass = !state.classId;
            ExcelExport.exportStudentProfileExcel(rows, grades, classes, {
                mode: 'roster_only',
                className: state.classId ? cm[state.classId] : (state.gradeId ? gm[state.gradeId] + '（全部班级）' : '（全部年级/班级）'),
                headTeacher: classObj ? (classObj.headTeacher || '未设置') : '-',
                grouped: multiClass,
                multiClass: multiClass,
                gradeLabel: state.gradeId ? gm[state.gradeId] : '全部',
                gradeName: classObj ? (gm[classObj.gradeId] || '') : '',
                academicYear: academicYear,
                termLabel: termLabel,
                scopeLabel: multiClass ? (state.gradeId ? gm[state.gradeId] : '全校') : (cm[state.classId] || ''),
                dormExitMap: getDormExitMap()
            }, ExcelExport.makeFileName(currentTerm, '学生名册', '（只导名册）')).then(function (ok) {
                if (!ok) SJ.Utils.alert('导出失败');
            });
            return;
        }
        ExcelExport.exportTeacherProfileExcel(rows, {
            mode: 'roster_only',
            academicYear: academicYear,
            termLabel: termLabel,
            scopeLabel: '全校',
            term: currentTerm,
            fileName: ExcelExport.makeFileName(currentTerm, '教职工名册', '（只导名册）')
        }).then(function (ok) {
            if (!ok) SJ.Utils.alert('导出失败');
        });
    });
    // ========== txt 导出（花名册纯文本版） ==========
    // 输出格式：仅表头行 + 数据行（无标题行、无合计行）
    // 字段顺序与 Excel 导出保持一致（学生用 ROSTER_STUDENT_HEADERS，教师用 TEACHER_HEADERS）
    // 复用函数：导出篮也调用此函数（rows 已按类型筛选并排序）
    function exportRosterToTxt(rows, type, scopeLabel) {
        rows = rows || [];
        type = type || state.rosterType;
        var lines = [];
        // YYYY-MM-DD → YYYY年MM月DD日（与 Excel 导出口径一致，复用本页 formatDateCN）
        function fmtDate(v) { return formatDateCN(v); }
        var TAB = '\t';
        // 字符串 → UTF-16 LE 字节数组（带 BOM），对应 Windows 记事本"Unicode"格式
        function strToUtf16LE(str) {
            var bytes = [0xFF, 0xFE]; // BOM (Little Endian)
            for (var i = 0; i < str.length; i++) {
                var code = str.charCodeAt(i);
                bytes.push(code & 0xFF, (code >> 8) & 0xFF);
            }
            return new Uint8Array(bytes);
        }

        if (type === 'student') {
            var grades = SJ.Dao.listByTerm(SJ.KEYS.GRADES, currentTerm);
            var classes = SJ.Dao.listByTerm(SJ.KEYS.CLASSES, currentTerm);
            var gm = {}, cm = {};
            grades.forEach(function (g) { gm[g.id] = g.name; });
            classes.forEach(function (c) { cm[c.id] = c.name; });
            var dormExitMap = getDormExitMap();
            // 统一按「年级顺序 → 班级号 → 班内录入顺序」排序（与 Excel 导出一致）
            rows = rows.map(function (s, i) { return { s: s, i: i }; }).sort(function (a, b) {
                var ga = SJ.Utils.gradeOrderByName(gm[a.s.gradeId] || '');
                var gb = SJ.Utils.gradeOrderByName(gm[b.s.gradeId] || '');
                if (ga !== gb) return ga - gb;
                var ca = a.s.classId ? parseInt(SJ.Utils.getClassCodeByName(cm[a.s.classId] || ''), 10) : 9999;
                var cb = b.s.classId ? parseInt(SJ.Utils.getClassCodeByName(cm[b.s.classId] || ''), 10) : 9999;
                if (ca !== cb) return ca - cb;
                return a.i - b.i;
            }).map(function (x) { return x.s; });

            // 仅保留表头 + 数据行（无标题行、无合计行）
            var headers = ExcelExport.ROSTER_STUDENT_HEADERS;
            lines.push(headers.map(function (h) { return h.text; }).join(TAB));
            rows.forEach(function (s, idx) {
                var cells = headers.map(function (h) {
                    switch (h.key) {
                        case 'seq': return (idx + 1);
                        case 'grade': return gm[s.gradeId] || '';
                        case 'class': return cm[s.classId] || '';
                        case 'boarderText':
                            return s.boarder === '1' ? '住校'
                                : (s.boarder === '0' ? '走读'
                                : (s.boarder === '2' ? '胶农'
                                : (s.boarder === '3' ? '走读+胶农'
                                : (s.boarder === '4' ? '住校+胶农' : ''))));
                        case 'dropoutNote':
                            return (s.position || '') + (SJ.MoveNote.text(s) ? ' ' + SJ.MoveNote.text(s) : '') + (dormExitMap[s.id] ? ' 退宿' : '');
                        case 'birthday':
                        case 'enrollDate':
                            return fmtDate(s[h.key]);
                        default:
                            return (s[h.key] === undefined || s[h.key] === null) ? '' : s[h.key];
                    }
                });
                lines.push(cells.join(TAB));
            });

            var fileName = ExcelExport.makeFileName(currentTerm, '学生花名册', 'txt导出')
                .replace(/\.xlsx$/, '.txt');
            var blob = new Blob([strToUtf16LE(lines.join('\r\n'))], { type: 'text/plain;charset=utf-16le' });
            SJ.FileSaver.save(blob, fileName);
        } else {
            // 仅保留表头 + 数据行（无标题行、无合计行）
            var headers2 = ExcelExport.TEACHER_HEADERS;
            lines.push(headers2.map(function (h) { return h.text; }).join(TAB));
            rows.forEach(function (t) {
                var cells2 = headers2.map(function (h) {
                    var val;
                    if (h.key === 'position') {
                        val = [t.position, t.jobTitle].filter(function (x) { return x; }).join('、');
                    } else if (h.key === 'remark') {
                        val = ((t.remark === undefined || t.remark === null) ? '' : t.remark) + (t.resign ? '（离职）' : '');
                    } else {
                        val = (t[h.key] === undefined || t[h.key] === null) ? '' : t[h.key];
                    }
                    if (h.key === 'hireDate' || h.key === 'birthday') val = fmtDate(val);
                    return val;
                });
                lines.push(cells2.join(TAB));
            });

            var fileName2 = ExcelExport.makeFileName(currentTerm, '教职工名册', 'txt导出')
                .replace(/\.xlsx$/, '.txt');
            var blob2 = new Blob([strToUtf16LE(lines.join('\r\n'))], { type: 'text/plain;charset=utf-16le' });
            SJ.FileSaver.save(blob2, fileName2);
        }
    }
    // ========== 下载模板 ==========
    $('#btn-template').on('click', function () {
        var mode = $('#export-mode').val() || 'all';
        var isTeacher = state.rosterType === 'teacher';
        // 教职工模板：与「导出」结构一致 —— 名册表头 + 一张空白个人简历表（含照片位、履历行）
        if (isTeacher) {
            var tplRows = SJ.Dao.listByTerm(SJ.KEYS.TEACHERS, currentTerm) || [];
            var tplAcademicYear = '', tplTermLabel = '';
            if (currentTerm) {
                var tplYearMatch = currentTerm.match(/^(\d{4}-\d{4})/);
                if (tplYearMatch) tplAcademicYear = tplYearMatch[1];
                var tplTermMatch = currentTerm.match(/(第一学期|第二学期)/);
                if (tplTermMatch) tplTermLabel = tplTermMatch[1];
            }
            ExcelExport.exportTeacherProfileExcel(tplRows, {
                mode: 'template',
                academicYear: tplAcademicYear,
                termLabel: tplTermLabel,
                term: currentTerm,
                fileName: ExcelExport.makeFileName(currentTerm, '教职工名册', '模板')
            }).then(function (ok) {
                if (!ok) SJ.Utils.alert('模板生成失败');
            });
            return;
        }
        // 模板表头必须与系统导出完全一致（列名+顺序），直接取导出用的表头常量；
        // 学生导出首列「序号」为自动编号，模板无需填写，剔除
        var headers = isTeacher
            ? ['序号'].concat(ExcelExport.TEACHER_HEADERS.map(function (h) { return h.text; }))
            : ExcelExport.ROSTER_STUDENT_HEADERS
                .filter(function (h) { return h.key !== 'seq'; })
                .map(function (h) { return h.text; });
        var COLS = headers.length;
        var wb = XLSX.utils.book_new();
        var name = isTeacher ? '教职工名册' : '学生名册';

        if (isTeacher || mode === 'all') {
            // 综合 / 教职工：R1 标题 + R2 表头
            var aoa = [
                [ExcelExport.buildExportTitle(currentTerm, name)],
                headers.slice()
            ];
            var ws = XLSX.utils.aoa_to_sheet(aoa);
            ws['!cols'] = ExcelExport.autoColWidths(aoa, 1);
            ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: COLS - 1 } }];
            ws['!freeze'] = { xSplit: '0', ySplit: '2', topLeftCell: 'A3', activePane: 'bottomLeft', state: 'frozen' };
            ExcelExport.applyStandardSheetStyle(ws, COLS, aoa.length, { hasFooter: false });
            XLSX.utils.book_append_sheet(wb, ws, name.length > 31 ? name.substring(0, 31) : name);
        } else {
            // 学生分班：每班一个 sheet，R1 标题 + R2 年级/班级/班主任 + R3 表头
            var grades = SJ.Dao.listByTerm(SJ.KEYS.GRADES, currentTerm);
            var classes = SJ.Dao.listByTerm(SJ.KEYS.CLASSES, currentTerm);
            var gm = {};
            grades.forEach(function (g) { gm[g.id] = g.name; });
            classes.sort(function (a, b) {
                var ga = SJ.Utils.gradeOrderByName(gm[a.gradeId] || '');
                var gb = SJ.Utils.gradeOrderByName(gm[b.gradeId] || '');
                if (ga !== gb) return ga - gb;
                return SJ.Utils.sortByClassName(a, b);
            });
            classes.forEach(function (c) {
                var gName = gm[c.gradeId] || '';
                var sheetName = gName + ' ' + c.name;
                if (sheetName.length > 31) sheetName = sheetName.substring(0, 31);
                var ht = c.headTeacher || '未设置';
                var aoa2 = [
                    [ExcelExport.buildExportTitle(currentTerm, '学生名册') + '    年级：' + gName + '    班级：' + c.name + '    班主任：' + ht],
                    headers.slice()
                ];
                var ws2 = XLSX.utils.aoa_to_sheet(aoa2);
                ws2['!cols'] = ExcelExport.autoColWidths(aoa2, 1);
                ws2['!merges'] = [
                    { s: { r: 0, c: 0 }, e: { r: 0, c: COLS - 1 } }
                ];
                ws2['!freeze'] = { xSplit: '0', ySplit: '2', topLeftCell: 'A3', activePane: 'bottomLeft', state: 'frozen' };
                ExcelExport.applyStandardSheetStyle(ws2, COLS, aoa2.length, { hasFooter: false });
                XLSX.utils.book_append_sheet(wb, ws2, sheetName.replace(/[:\\\/\?\*\[\]]/g, '_'));
            });
            if (!wb.SheetNames.length) {
                var aoa3 = [
                    [ExcelExport.buildExportTitle(currentTerm, '学生名册')],
                    headers.slice()
                ];
                var ws3 = XLSX.utils.aoa_to_sheet(aoa3);
                ws3['!cols'] = ExcelExport.autoColWidths(aoa3, 1);
                ws3['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: COLS - 1 } }];
                ws3['!freeze'] = { xSplit: '0', ySplit: '2', topLeftCell: 'A3', activePane: 'bottomLeft', state: 'frozen' };
                ExcelExport.applyStandardSheetStyle(ws3, COLS, 2, { hasFooter: false });
                XLSX.utils.book_append_sheet(wb, ws3, name);
            }
        }
        var fname = ExcelExport.makeFileName(currentTerm, name, mode === 'byclass' ? '分班模板' : '模板');
        ExcelExport.saveWorkbook(wb, fname);
    });
    // ========== 学生新增/编辑模态框（名册内置） ==========
    function loadGradeOptionsS() {
        var grades = SJ.Dao.listByTerm(SJ.KEYS.GRADES, currentTerm);
        var opt = '<option value="" disabled selected hidden>请选择年级</option>' +
            grades.map(function (g) { return '<option value="' + g.id + '"' + (g.status !== '1' ? ' disabled' : '') + '>' + SJ.Utils.escape(g.name) + (g.status !== '1' ? '(停用)' : '') + '</option>'; }).join('');
        $('#f-s-gradeId').html(opt);
    }
    function reloadClassOptionsS(gradeId, $sel, includeAll) {
        if (includeAll) {
            var classes = SJ.Dao.listByTerm(SJ.KEYS.CLASSES, currentTerm).filter(function (c) { return !gradeId || c.gradeId === gradeId; });
            classes.sort(SJ.Utils.sortByClassName);
            var opt = '<option value="">全部班级</option>';
            opt += classes.map(function (c) { return '<option value="' + c.id + '">' + SJ.Utils.escape(c.name) + '</option>'; }).join('');
            $sel.html(opt);
        } else {
            var opt2 = '<option value="" disabled selected hidden>请选择班级</option>';
            for (var i = 1; i <= 100; i++) { opt2 += '<option value="' + i + '班">' + i + '班</option>'; }
            $sel.html(opt2);
        }
    }
    // 班级名 → classId（自动查找/创建）
    function findOrCreateClassIdS(gradeId, className) {
        if (!gradeId || !className) return '';
        var classes = SJ.Dao.listByTerm(SJ.KEYS.CLASSES, currentTerm);
        var existing = classes.filter(function (c) { return c.gradeId === gradeId && c.name === className; })[0];
        if (existing) return existing.id;
        var newClass = { id: SJ.Utils.genId('C'), gradeId: gradeId, name: className, headTeacher: '', createTime: SJ.SCHOOL_START_DATE, term: currentTerm };
        SJ.Dao.add(SJ.KEYS.CLASSES, newClass);
        return newClass.id;
    }
    function getClassNameByIdS(classId) {
        if (!classId) return '';
        var c = SJ.Dao.list(SJ.KEYS.CLASSES).filter(function (x) { return x.id === classId; })[0];
        return c ? c.name : '';
    }
    function loadPositionDatalistS() {
        var all = SJ.Dao.list(SJ.KEYS.POSITIONS) || [];
        var students = all.filter(function (p) { return !p.type || p.type === 'student' || p.type === 'all'; })
            .map(function (p) { return p.name; });
        SJ.Utils.autocomplete('#f-s-position', '#position-student-list-roster', students, function (val) {
            // 选择字典项后，追加到输入框文字中
            var cur = $.trim($('#f-s-position').val());
            if (cur && cur !== val) {
                var arr = cur.split(/[、,，;；\s]+/).filter(function (x) { return x; });
                if (arr.indexOf(val) < 0) {
                    $('#f-s-position').val(cur + '、' + val);
                }
            } else {
                $('#f-s-position').val(val);
            }
        });
    }
    // 回车/分隔键提交：把当前输入内容规范化（去重、用顿号连接）
    $('#f-s-position').on('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ',' || e.key === '，' || e.key === '、' || e.key === ';') {
            if (e.key === 'Enter') {
                // 让 autocomplete 处理 Enter 选择，只在下拉关闭时做规范化
                var $dd = $('#position-student-list-roster');
                if ($dd.is(':visible')) return; // 交给 autocomplete 处理
            }
            e.preventDefault();
            var v = $.trim($(this).val());
            if (v) {
                var arr = v.split(/[、,，;；\s]+/).filter(function (x) { return x; });
                // 去重
                var seen = {};
                arr = arr.filter(function (x) { return seen[x] ? false : (seen[x] = true); });
                $(this).val(arr.join('、'));
            }
        }
    });

    function setStudentFormPhoto(dataUrl) {
        $('#f-s-photo').val(dataUrl || '');
        if (dataUrl) {
            $('#formPhotoPreviewS').html('<img src="' + dataUrl + '" alt="证件照">');
            $('#btn-form-photo-clear-s').show();
        } else {
            $('#formPhotoPreviewS').html('<span class="photo-preview-empty">无</span>');
            $('#btn-form-photo-clear-s').hide();
        }
    }

    // 学生类型下拉回显：标准类型直接选中；非标准旧值（历史/导入）补一个"可选中"的临时项承载当前值
    function setStudentTypeSelect(val) {
        var $sel = $('#f-s-remark');
        $sel.find('option[data-custom="1"]').remove();
        if (val && $sel.find('option[value="' + val.replace(/"/g, '&quot;') + '"]').length > 0) {
            $sel.val(val);
        } else if (val) {
            // 注意绝不能加 disabled —— jQuery .val() 对"选中项为禁用项"的下拉返回 null，
            // 保存时会把 remark 读成空，导致类型被清空。
            $sel.prepend('<option data-custom="1" value="' + SJ.Utils.escape(val) + '" selected>' + SJ.Utils.escape(val) + '</option>');
        } else {
            $sel.val('');
        }
    }

    // 退学日期启用/禁用：sj-datepicker 把原生 date input 转成了可见文本框（.sj-dp-input），
    // 转换时不继承 disabled，必须同时切换可见文本框，否则用户始终能输入
    function setDropoutDateEnabled(on) {
        var $hid = $('#f-s-dropoutDate');
        $hid.prop('disabled', !on);
        $hid.closest('.sj-dp-wrap').find('.sj-dp-input').prop('disabled', !on);
    }

    // 离职日期启用/禁用（同退学日期）
    function setResignDateEnabled(on) {
        var $hid = $('#f-t-resignDate');
        $hid.prop('disabled', !on);
        $hid.closest('.sj-dp-wrap').find('.sj-dp-input').prop('disabled', !on);
    }

    // 学生类型展示文本：仅显示类型本身；退学状态由「备注」列单独展示，避免两列重复
    function studentTypeText(s) {
        return $.trim(s.remark || '');
    }

    function openStudentAddModal() {
        $('#studentModalTitle').text('新增学生');
        $('#studentForm')[0].reset();
        setStudentTypeSelect('');
        $('#f-s-id').val('');
        var _today = SJ.Utils.today();
        $('#f-s-enrollDate').val(_today);
        $('#f-s-studentNo').val(SJ.Utils.nextStudentNo(_today));
        $('#f-s-gender').val('男');
        setStudentFormPhoto('');
        loadGradeOptionsS();
        loadPositionDatalistS();
        $('#f-s-position').val('');
        $('#f-s-gradeId').val('');
        reloadClassOptionsS('', $('#f-s-classId'), false);
        $('#f-s-dropout').prop('checked', false);
        $('#f-s-dropoutDate').val('');
        setDropoutDateEnabled(false);
        $('#f-s-dormExit').prop('checked', false);
        $('#f-s-dormExitDate').val('');
        setDormDateEnabled(false);
        new bootstrap.Modal('#studentModal').show();
    }

    function openStudentEditModal(id) {
        var s = SJ.Dao.listByTerm(SJ.KEYS.STUDENTS, currentTerm).filter(function (x) { return x.id === id; })[0];
        if (!s) return;
        $('#studentModalTitle').text('编辑学生');
        $('#f-s-id').val(s.id);
        $('#f-s-studentNo').val(s.studentNo).data('orig', s.studentNo || ''); // 记录原学籍号，入学日期联动以它为基准
        $('#f-s-name').val(s.name);
        $('#f-s-gender').val(s.gender);
        $('#f-s-birthday').val(s.birthday || '');
        $('#f-s-enrollDate').val(s.enrollDate || '');
        $('#f-s-guardianName').val(s.guardianName || '');
        $('#f-s-guardianPhone').val(s.guardianPhone || '');
        $('#f-s-nativePlace').val(s.nativePlace || '');
        $('#f-s-ethnicity').val(s.ethnicity || '');
        $('#f-s-boarder').val(s.boarder !== undefined ? s.boarder : '');
        $('#f-s-householdAddress').val(s.householdAddress || '');
        $('#f-s-address').val(s.address || '');
        setStudentTypeSelect(s.remark || '');
        setStudentFormPhoto(s.photo || '');
        loadGradeOptionsS();
        loadPositionDatalistS();
        $('#f-s-position').val(s.position || '');
        $('#f-s-gradeId').val(s.gradeId);
        reloadClassOptionsS(s.gradeId, $('#f-s-classId'), false);
        $('#f-s-classId').val(getClassNameByIdS(s.classId)); // classId → 班级名回填
        $('#f-s-dropout').prop('checked', !!s.dropout);
        $('#f-s-dropoutDate').val(s.dropoutDate || '');
        setDropoutDateEnabled(!!s.dropout);
        var _dormExit = getDormExitMap()[s.id] || '';
        $('#f-s-dormExit').prop('checked', !!_dormExit);
        $('#f-s-dormExitDate').val(_dormExit);
        setDormDateEnabled(!!_dormExit);
        new bootstrap.Modal('#studentModal').show();
    }

    // 学生表单级联
    $content.on('change', '#f-s-gradeId', function () {
        reloadClassOptionsS($(this).val(), $('#f-s-classId'), false);
    });
    $content.on('change', '#f-s-enrollDate', function () {
        if (!$('#f-s-id').val()) {
            // 新增：入学时间变化时重新生成学籍号
            $('#f-s-studentNo').val(SJ.Utils.nextStudentNo($(this).val()));
        } else {
            // 编辑：入学日期变更 → 学籍号日期段联动更新（以打开弹窗时的原学籍号为基准，序号不变）
            var _base = $('#f-s-studentNo').data('orig') || $('#f-s-studentNo').val();
            $('#f-s-studentNo').val(SJ.Utils.rebuildStudentNoByEnroll(_base, $(this).val(), $('#f-s-id').val()));
        }
    });

    // 退宿勾选：勾选后可填退宿日期（默认当天），并自动把住宿情况/类型转成走读；取消勾选恢复
    // 学生弹窗在 #app 之外，直接绑定
    $('#f-s-dormExit').on('change', function () {
        var _on = $(this).is(':checked');
        setDormDateEnabled(_on);
        if (_on) {
            if (!$('#f-s-dormExitDate').val()) $('#f-s-dormExitDate').val(SJ.Utils.today());
            var _b = String($('#f-s-boarder').val() || '');
            if (_b === '1') $('#f-s-boarder').val('0');
            else if (_b === '4') $('#f-s-boarder').val('3');
            var _t = $.trim($('#f-s-remark').val() || '');
            if (/住校\s*$/.test(_t)) $('#f-s-remark').val(_t.replace(/住校\s*$/, '走读'));
        } else {
            var _b2 = String($('#f-s-boarder').val() || '');
            if (_b2 === '0') $('#f-s-boarder').val('1');
            else if (_b2 === '3') $('#f-s-boarder').val('4');
            var _t2 = $.trim($('#f-s-remark').val() || '');
            if (/走读\s*$/.test(_t2)) $('#f-s-remark').val(_t2.replace(/走读\s*$/, '住校'));
        }
    });

    // 退学勾选：勾选后可填退学日期（默认当天），取消勾选则禁用
    // 注意：学生弹窗在 #app/#content 之外，不能用 $content 委托绑定（事件冒泡不到），必须直接绑定
    $('#f-s-dropout').on('change', function () {
        var _on = $(this).is(':checked');
        setDropoutDateEnabled(_on);
        if (_on && !$('#f-s-dropoutDate').val()) $('#f-s-dropoutDate').val(SJ.Utils.today());
    });

    // 类型联动住宿情况：选择「类型」后，按其末尾「· 住校 / · 走读 / · 走读（一餐） / · 走读（两餐）」自动同步「住宿情况」
    // 无住校/走读后缀的类型（如"未分类"）不改动住宿情况
    $('#f-s-remark').on('change', function () {
        var _t = $.trim($(this).val());
        if (/住校(（一餐）|（两餐）)?\s*$/.test(_t)) $('#f-s-boarder').val('1');
        else if (/走读(（一餐）|（两餐）)?\s*$/.test(_t)) $('#f-s-boarder').val('0');
    });

    // 住宿情况反向联动：改成走读时，住校档 → 走读档（不带餐次，保持原行为）；
    // 改成住校时，走读档（含一餐/两餐）→ 住校档；已是走读餐次档的不再改动餐次后缀。
    $('#f-s-boarder').on('change', function () {
        var _b = String($(this).val() || '');
        var _t = $.trim($('#f-s-remark').val() || '');
        if (!_t) return;
        if (_b === '1' || _b === '4') {
            if (/走读(（一餐）|（两餐）)?\s*$/.test(_t)) {
                $('#f-s-remark').val(_t.replace(/走读(（一餐）|（两餐）)?\s*$/, '住校'));
            }
        } else if (_b === '0' || _b === '3') {
            if (/住校\s*$/.test(_t)) {
                $('#f-s-remark').val(_t.replace(/住校\s*$/, '走读'));
            }
        }
    });

    // 学生照片上传
    $('#btn-form-photo-s').on('click', function () { $('#formPhotoFileS').click(); });
    $('#btn-form-photo-clear-s').on('click', function () { setStudentFormPhoto(''); });
    $('#formPhotoFileS').on('change', function (e) {
        var file = e.target.files[0];
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) { SJ.Utils.alert('照片不能超过 5MB'); return; }
        var reader = new FileReader();
        reader.onload = function (evt) {
            SJ.Utils.compressPhotoAsync(evt.target.result, 300, 0.7, function (compressed) {
                setStudentFormPhoto(compressed);
            });
        };
        reader.readAsDataURL(file);
        this.value = '';
    });

    // 学生保存
    $('#btn-save-s').on('click', async function () {
        var id = $('#f-s-id').val();
        var studentNo = $.trim($('#f-s-studentNo').val());
        var name = $.trim($('#f-s-name').val());
        var gradeId = $('#f-s-gradeId').val();
        var className = $('#f-s-classId').val(); // 值=班级名
        if (!studentNo) { SJ.Utils.alert('学籍号生成失败，请重开弹窗'); return; }
        if (!name) { SJ.Utils.alert('请输入姓名'); return; }
        if (!gradeId) { SJ.Utils.alert('请选择所属年级'); return; }
        if (!className) { SJ.Utils.alert('请选择所属班级'); return; }
        var classId = findOrCreateClassIdS(gradeId, className); // 班级名 → classId
        var phone = $.trim($('#f-s-guardianPhone').val());
        if (phone && !SJ.Utils.isValidPhone(phone)) { SJ.Utils.alert('监护人电话格式不正确'); return; }
        var _bd = $('#f-s-birthday').val() || '';
        var _gd = $('#f-s-gender').val() || '';
        // ====== 一人一籍（学籍号）一致性校验 ======
        // 1) 当前学期查重：同学期不能有两份同一人
        var all = SJ.Dao.listByTerm(SJ.KEYS.STUDENTS, currentTerm);
        if (studentNo && all.some(function (x) { return x.studentNo === studentNo && x.id !== id; })) {
            SJ.Utils.alert('学籍号 ' + studentNo + ' 已存在'); return;
        }
        if (_bd && all.some(function (x) {
            return x.id !== id && $.trim(x.name || '') === name && $.trim(x.gender || '') === _gd && $.trim(x.birthday || '') === _bd;
        })) {
            SJ.Utils.alert('同名同性别同出生日期的学生已存在，请勿重复录入'); return;
        }
        var dupNameCls = all.some(function (x) {
            return x.id !== id && $.trim(x.name || '') === name && x.gradeId === gradeId && x.classId === classId;
        });
        if (dupNameCls) { SJ.Utils.alert('"' + name + '" 在该班已存在'); return; }
        // 2) 跨学期识别同一人 → 复用旧学籍号（一人一籍，终身不变）
        //    不依赖用户填的号（新增弹窗预填的是新号，全校查不到）→ 用身份匹配
        if (!id) {
            var reusedSNo = SJ.Utils.findExistingStudentNo({
                name: name,
                gender: _gd,
                birthday: _bd,
                enrollDate: $('#f-s-enrollDate').val() || '',
                nativePlace: SJ.Utils.normalizeNativePlace($('#f-s-nativePlace').val()) || '',
                ethnicity: $.trim($('#f-s-ethnicity').val()) || '',
                guardianName: $.trim($('#f-s-guardianName').val()) || ''
            });
            if (reusedSNo && reusedSNo !== studentNo) {
                // 在籍：检测到历史记录，复用旧学籍号
                if (!(await askConfirm(
                    '【在籍学生】该学生（姓名"' + name + '"）在系统中已存在\n'
                    + '历史学籍号：' + reusedSNo + '\n'
                    + '本次新生成：' + studentNo + '\n\n'
                    + '按「一人一籍，终身不变」原则，将复用历史学籍号。\n'
                    + '是否确认保存？'
                )))
                return;
                studentNo = reusedSNo;
                $('#f-s-studentNo').val(studentNo);
            } else if (reusedSNo) {
                // 在籍：用户填的号与历史号一致，仅提示
                if (!(await askConfirm(
                    '【在籍学生】该学生（姓名"' + name + '"）在系统中已存在\n'
                    + '学籍号：' + reusedSNo + '\n\n'
                    + '将复用历史学籍号保存。是否确认？'
                )))
                return;
                studentNo = reusedSNo;
                $('#f-s-studentNo').val(studentNo);
            } else {
                // 新入籍：确认分配新号
                if (!(await askConfirm(
                    '【新入籍学生】该学生（姓名"' + name + '"）为新入籍\n'
                    + '将分配新学籍号：' + studentNo + '\n\n'
                    + '是否确认保存？'
                )))
                return;
            }
        }
        var data = {
            studentNo: studentNo,
            name: name,
            gender: _gd,
            birthday: _bd,
            enrollDate: $('#f-s-enrollDate').val() || SJ.Utils.today(),
            guardianName: $.trim($('#f-s-guardianName').val()),
            guardianPhone: phone,
            nativePlace: SJ.Utils.normalizeNativePlace($('#f-s-nativePlace').val()),
            ethnicity: $.trim($('#f-s-ethnicity').val()),
            boarder: $('#f-s-boarder').val() || '',
            householdAddress: $.trim($('#f-s-householdAddress').val()),
            address: $.trim($('#f-s-address').val()),
            remark: $.trim($('#f-s-remark').val()),
            dropout: $('#f-s-dropout').is(':checked'),
            dropoutDate: $('#f-s-dropout').is(':checked') ? ($('#f-s-dropoutDate').val() || '') : '',
            gradeId: gradeId,
            classId: classId,
            position: $.trim($('#f-s-position').val()),
            photo: $('#f-s-photo').val() || ''
        };
        if (id) {
            var orig = (SJ.Dao.list(SJ.KEYS.STUDENTS) || []).filter(function (x) { return x.id === id; })[0];
            data.createTime = (orig && orig.createTime) || Date.now();
            // 编辑路径不覆盖原学期；未在表单内的既有字段（扩展录入等）随 patch 合并保留
            delete data.term;
            // 入学日期变更 → 学籍号日期段联动（一人一籍：全校跨学期同号记录一起更新）
            var _noLinked = false;
            if (orig && $.trim(orig.enrollDate || '') !== $.trim(data.enrollDate || '')) {
                var _newNo = SJ.Utils.rebuildStudentNoByEnroll(orig.studentNo, data.enrollDate, id);
                if (_newNo && _newNo !== orig.studentNo) {
                    data.studentNo = _newNo;
                    var _globalStudents = SJ.Dao.list(SJ.KEYS.STUDENTS);
                    _globalStudents.forEach(function (x) { if (x.studentNo === orig.studentNo) x.studentNo = _newNo; });
                    SJ.Dao.save(SJ.KEYS.STUDENTS, _globalStudents);
                    _noLinked = true;
                }
            }
            SJ.AdminGuard.requireAuth('编辑学生学籍信息', function () {
                SJ.Dao.patch(SJ.KEYS.STUDENTS, id, data);
                // 退宿联动学杂费：勾了=登记退宿日期，取消=撤销退宿（退费流水一并撤销）
                syncDormExitForStudent(id, $('#f-s-dormExit').is(':checked') ? ($('#f-s-dormExitDate').val() || '') : '');
                SJ.Utils.alert(_noLinked
                    ? '修改成功，学籍号已联动更新为 ' + data.studentNo
                    : '修改成功');
                bootstrap.Modal.getInstance(document.getElementById('studentModal')).hide();
                renderTableAndStat();
                renderSide();
            });
        } else {
            data.term = currentTerm;
            data.createTime = Date.now();
            data.id = SJ.Utils.genId('S');
            // 主档状态初始化：保留 dropout 兼容，status 兜底推导
            data.status = data.dropout ? '退学' : '在读';
            data.statusDate = data.dropout ? (data.dropoutDate || '') : (data.enrollDate || '');
            SJ.Dao.add(SJ.KEYS.STUDENTS, data);
            // 写「入学」流水
            var _moves = getStudentMoves();
            _moves.push({
                id: SJ.Utils.genId('SM'), term: currentTerm, studentId: data.id,
                name: data.name || '', studentNo: data.studentNo || '',
                type: '入学', date: data.enrollDate || SJ.Utils.today(), reason: '', returnDate: '',
                operator: moveOperator(), approver: '', approveDate: '', docId: '', remark: '',
                createdAt: Date.now()
            });
            SJ.Dao.save(MOVE_KEY, _moves);
            syncDormExitForStudent(data.id, $('#f-s-dormExit').is(':checked') ? ($('#f-s-dormExitDate').val() || '') : '');
            SJ.Utils.alert('新增成功');
            bootstrap.Modal.getInstance(document.getElementById('studentModal')).hide();
            renderTableAndStat();
            renderSide();
        }
    });

    // ========== 教职工新增/编辑模态框（名册内置）：职务使用普通文本框，保持简单 ==========
    function loadPositionDatalistT() {
        var all = SJ.Dao.list(SJ.KEYS.POSITIONS) || [];
        var list = all.filter(function (p) { return !p.type || p.type === 'teacher' || p.type === 'all'; })
            .map(function (p) { return p.name; });
        SJ.Utils.autocomplete('#f-t-position', '#position-teacher-list-roster', list, function (val) {
            var cur = $.trim($('#f-t-position').val());
            if (cur && cur !== val) {
                var arr = cur.split(/[、,，;；\s]+/).filter(function (x) { return x; });
                if (arr.indexOf(val) < 0) {
                    $('#f-t-position').val(cur + '、' + val);
                }
            } else {
                $('#f-t-position').val(val);
            }
        });
    }
    // 教职工职务：回车/分隔键提交时规范化（去重、顿号连接）
    $content.on('keydown', '#f-t-position', function (e) {
        if (e.key === 'Enter' || e.key === ',' || e.key === '，' || e.key === '、' || e.key === ';') {
            if (e.key === 'Enter') {
                var $dd = $('#position-teacher-list-roster');
                if ($dd.is(':visible')) return;
            }
            e.preventDefault();
            var v = $.trim($(this).val());
            if (v) {
                var arr = v.split(/[、,，;；\s]+/).filter(function (x) { return x; });
                var seen = {};
                arr = arr.filter(function (x) { return seen[x] ? false : (seen[x] = true); });
                $(this).val(arr.join('、'));
            }
        }
    });

    function setTeacherFormPhoto(dataUrl) {
        $('#f-t-photo').val(dataUrl || '');
        if (dataUrl) {
            $('#formPhotoPreviewT').html('<img src="' + dataUrl + '" alt="证件照">');
            $('#btn-form-photo-clear-t').show();
        } else {
            $('#formPhotoPreviewT').html('<span class="photo-preview-empty">无</span>');
            $('#btn-form-photo-clear-t').hide();
        }
    }

    function openTeacherAddModal() {
        $('#teacherModalTitle').text('新增教职工');
        $('#teacherForm')[0].reset();
        $('#f-t-id').val('');
        var _today = SJ.Utils.today();
        $('#f-t-hireDate').val(_today);
        $('#f-t-teacherNo').val(SJ.Utils.nextTeacherNo(_today));
        setTeacherFormPhoto('');
        loadPositionDatalistT();
        $('#f-t-resign').prop('checked', false);
        $('#f-t-resignDate').val('');
        setResignDateEnabled(false);
        new bootstrap.Modal('#teacherModal').show();
    }

    function openTeacherEditModal(id) {
        var t = SJ.Dao.listByTerm(SJ.KEYS.TEACHERS, currentTerm).filter(function (x) { return x.id === id; })[0];
        if (!t) return;
        $('#teacherModalTitle').text('编辑教职工');
        $('#f-t-id').val(t.id);
        $('#f-t-teacherNo').val(t.teacherNo);
        $('#f-t-name').val(t.name);
        $('#f-t-idCard').val(t.idCard || '');
        $('#f-t-gender').val(t.gender || '');
        $('#f-t-nativePlace').val(t.nativePlace || '');
        $('#f-t-ethnicity').val(t.ethnicity || '');
        $('#f-t-birthday').val(t.birthday || '');
        $('#f-t-address').val(t.address || '');
        $('#f-t-department').val(t.department || '');
        $('#f-t-staffCat').val(SJ.Utils.staffCatValue(t));
        $('#f-t-phone').val(t.phone || '');
        $('#f-t-phone2').val(t.phone2 || '');
        $('#f-t-hireDate').val(t.hireDate || '');
        $('#f-t-education').val(t.education || '');
        $('#f-t-remark').val(t.remark || '');
        $('#f-t-position').val(t.position || '');
        $('#f-t-resign').prop('checked', !!t.resign);
        $('#f-t-resignDate').val(t.resignDate || '');
        setResignDateEnabled(!!t.resign);
        setTeacherFormPhoto(t.photo || '');
        loadPositionDatalistT();
        new bootstrap.Modal('#teacherModal').show();
    }

    // 教师入职日期变化时自动重新生成工号（仅新增时）
    $content.on('change', '#f-t-hireDate', function () {
        if ($('#f-t-id').val()) return;
        $('#f-t-teacherNo').val(SJ.Utils.nextTeacherNo($(this).val()));
    });

    // 离职勾选：勾选后可填离职日期（默认当天），取消勾选则禁用（教师弹窗在 #app/#content 之外，直接绑定）
    $('#f-t-resign').on('change', function () {
        var _on = $(this).is(':checked');
        setResignDateEnabled(_on);
        if (_on && !$('#f-t-resignDate').val()) $('#f-t-resignDate').val(SJ.Utils.today());
    });

    // 教师照片上传
    $('#btn-form-photo-t').on('click', function () { $('#formPhotoFileT').click(); });
    $('#btn-form-photo-clear-t').on('click', function () { setTeacherFormPhoto(''); });
    $('#formPhotoFileT').on('change', function (e) {
        var file = e.target.files[0];
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) { SJ.Utils.alert('照片不能超过 5MB'); return; }
        var reader = new FileReader();
        reader.onload = function (evt) {
            SJ.Utils.compressPhotoAsync(evt.target.result, 300, 0.7, function (compressed) {
                setTeacherFormPhoto(compressed);
            });
        };
        reader.readAsDataURL(file);
        this.value = '';
    });

    // 教师保存
    $('#btn-save-t').on('click', async function () {
        var id = $('#f-t-id').val();
        var teacherNo = $('#f-t-teacherNo').val();
        var name = $.trim($('#f-t-name').val());
        var idCard = $.trim($('#f-t-idCard').val());
        if (!name) { SJ.Utils.alert('请输入姓名'); return; }
        if (idCard && !/^[^\s\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]{6,30}$/.test(idCard)) { SJ.Utils.alert('身份证号格式不正确（6~30位，不含空格和汉字）'); return; }
        var phone = $.trim($('#f-t-phone').val());
        if (phone && !SJ.Utils.isValidPhone(phone)) { SJ.Utils.alert('联系电话格式不正确'); return; }
        var phone2 = $.trim($('#f-t-phone2').val());
        if (phone2 && !SJ.Utils.isValidPhone(phone2)) { SJ.Utils.alert('电话2格式不正确'); return; }
        var fBirthday = $('#f-t-birthday').val() || '';
        var fGender = $('#f-t-gender').val() || '';
        // ====== 一人一号（工号）一致性校验 ======
        // 1) 当前学期查重：身份证号 / 工号 / 核心身份 都不能重复
        var all = SJ.Dao.listByTerm(SJ.KEYS.TEACHERS, currentTerm);
        if (idCard && all.some(function (x) { return x.idCard === idCard && x.id !== id; })) {
            SJ.Utils.alert('身份证号 ' + idCard + ' 已存在'); return;
        }
        if (teacherNo && all.some(function (x) { return x.teacherNo === teacherNo && x.id !== id; })) {
            SJ.Utils.alert('工号 ' + teacherNo + ' 已存在'); return;
        }
        if (fBirthday && all.some(function (x) {
            return x.id !== id && $.trim(x.name || '') === name && $.trim(x.gender || '') === fGender && $.trim(x.birthday || '') === fBirthday;
        })) {
            SJ.Utils.alert('同名同性别同出生日期的教职工已存在，请勿重复录入');
            return;
        }
        // 2) 跨学期识别同一人 → 复用旧工号（一人一号，终身不变）
        //    不依赖用户填的号（新增弹窗预填的是新号，全校查不到）→ 用身份匹配
        if (!id) {
            var reusedTNo = SJ.Utils.findExistingTeacherNo({
                name: name,
                gender: fGender,
                birthday: fBirthday,
                hireDate: $('#f-t-hireDate').val() || '',
                nativePlace: SJ.Utils.normalizeNativePlace($('#f-t-nativePlace').val()) || '',
                ethnicity: $.trim($('#f-t-ethnicity').val()) || '',
                idCard: idCard
            });
            if (reusedTNo && reusedTNo !== teacherNo) {
                // 在籍：检测到历史记录，复用旧工号
                if (!(await askConfirm(
                    '【在籍教职工】该教职工（姓名"' + name + '"）在系统中已存在\n'
                    + '历史工号：' + reusedTNo + '\n'
                    + '本次新生成：' + teacherNo + '\n\n'
                    + '按「一人一号，终身不变」原则，将复用历史工号。\n'
                    + '是否确认保存？'
                )))
                return;
                teacherNo = reusedTNo;
                $('#f-t-teacherNo').val(teacherNo);
            } else if (reusedTNo) {
                if (!(await askConfirm(
                    '【在籍教职工】该教职工（姓名"' + name + '"）在系统中已存在\n'
                    + '工号：' + reusedTNo + '\n\n'
                    + '将复用历史工号保存。是否确认？'
                )))
                return;
                teacherNo = reusedTNo;
                $('#f-t-teacherNo').val(teacherNo);
            } else {
                // 新入籍：确认分配新号
                if (!(await askConfirm(
                    '【新入籍教职工】该教职工（姓名"' + name + '"）为新入籍\n'
                    + '将分配新工号：' + teacherNo + '\n\n'
                    + '是否确认保存？'
                )))
                return;
            }
        }
        var data = {
            teacherNo: teacherNo, name: name,
            idCard: idCard,
            gender: fGender,
            nativePlace: SJ.Utils.normalizeNativePlace($('#f-t-nativePlace').val()),
            ethnicity: $.trim($('#f-t-ethnicity').val()),
            birthday: fBirthday,
            address: $.trim($('#f-t-address').val()),
            position: $.trim($('#f-t-position').val()),
            department: $.trim($('#f-t-department').val()),
            staffCat: $.trim($('#f-t-staffCat').val()),
            phone: phone,
            phone2: phone2,
            hireDate: $('#f-t-hireDate').val() || SJ.Utils.today(),
            education: $('#f-t-education').val() || '',
            remark: $.trim($('#f-t-remark').val()),
            resign: $('#f-t-resign').is(':checked'),
            resignDate: $('#f-t-resign').is(':checked') ? ($('#f-t-resignDate').val() || '') : '',
            photo: $('#f-t-photo').val() || ''
        };
        if (id) {
            var orig = (SJ.Dao.list(SJ.KEYS.TEACHERS) || []).filter(function (x) { return x.id === id; })[0];
            data.createTime = (orig && orig.createTime) || Date.now();
            // 编辑路径不覆盖原学期；jobTitle/degree/subject/appointmentDate/highestEducation/highestDegree
            // 等未在表单内的既有扩展字段随 patch 合并保留
            delete data.term;
            SJ.AdminGuard.requireAuth('编辑教职工信息', function () {
                SJ.Dao.patch(SJ.KEYS.TEACHERS, id, data);
                SJ.Utils.alert('修改成功');
                bootstrap.Modal.getInstance(document.getElementById('teacherModal')).hide();
                renderTableAndStat();
                renderSide();
            });
        } else {
            data.term = currentTerm;
            data.createTime = Date.now();
            data.id = SJ.Utils.genId('T');
            SJ.Dao.add(SJ.KEYS.TEACHERS, data);
            SJ.Utils.alert('新增成功');
            bootstrap.Modal.getInstance(document.getElementById('teacherModal')).hide();
            renderTableAndStat();
            renderSide();
        }
    });

    function renderAll() {
        syncPreviewVisibility();
        renderSide();
        renderFilterBar();
        renderTableAndStat();
    }

    // 当前学期为空：显示提示
    if (!currentTerm) {
        $content.prepend(
            '<div class="alert alert-warning" style="margin:10px 0;">' +
            '<strong>提示：</strong>请先在右上角选择或添加学年学期' +
            '</div>'
        );
    }
    renderAll();
});
