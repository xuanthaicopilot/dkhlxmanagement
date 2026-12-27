'use strict';

// React is the default for routes in this build-time registry. Removing a key restores
// the previous screen. Menu/feature gating and server permissions still apply.
const reactDomains = {
    g2: ['dashboard', 'tasks', 'search', 'leads', 'contacts'],
    g3: ['calendar', 'hoc-vien', 'students', 'courses', 'instructors', 'exams', 'sat-hach',
        'partners', 'mau-ho-so', 'lo-trinh', 'templates'],
    g4: ['inbox', 'live', 'automation', 'live-performance', 'conversion'],
    g5: ['finance', 'gia-doi-soat', 'pricing', 'reconciliation', 'attribution',
        'bao-cao', 'funnel', 'live-finance'],
    g6: ['portal', 'users', 'import', 'integrations', 'office-automation', 'audit',
        'backups', 'guide', 'bug-reports', 'check-in']
};

function createLeadPilot() {
    let active = null, assets = null;
    const group = key => Object.keys(reactDomains).find(g => reactDomains[g].includes(key));
    const visible = () => menu.filter(item => item[3].includes(me.role)).map(item => item[0]);
    const enabled = key => new URLSearchParams(location.search).get('ui') !== 'razor' &&
        !!group(key) && (key === 'check-in' ? me.role === 'Student' : visible().includes(key));
    const beforeUnload = event => {
        if (active && active.state !== 'clean') { event.preventDefault(); event.returnValue = true; }
    };
    let checkingLeave = false;
    async function leave() {
        const previous = active;
        if (!previous) return true;
        const blocked = () => {
            if (active === previous && location.href !== previous.url)
                history.pushState(null, '', previous.url);
            if (previous.state === 'writing') notice('Đang lưu. Vui lòng chờ xác nhận.', true);
            return false;
        };
        if (previous.state === 'writing') return blocked();
        if (checkingLeave) return false;
        if (previous.state === 'dirty') {
            checkingLeave = true;
            try {
                if (!await askBusinessConfirmation('Thay đổi chưa được lưu. Bỏ bản nháp và rời màn hình?',
                    {title:'Rời màn hình đang chỉnh sửa?',accept:'Bỏ bản nháp',cancel:'Tiếp tục chỉnh sửa'}))
                    return blocked();
            } finally { checkingLeave = false; }
        }
        if (active !== previous) return false;
        if (previous.state === 'writing') return blocked();
        active = null;
        window.removeEventListener('beforeunload', beforeUnload);
        previous.unmount?.();
        return true;
    }
    function stylesheet(href) {
        return new Promise((resolve, reject) => {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = href;
            link.onload = resolve;
            link.onerror = reject;
            document.head.append(link);
        });
    }
    async function load() {
        const res = await fetch('/lead-ui/manifest.json', {cache:'no-store', redirect:'error'});
        if (!res.ok) throw new Error();
        const entry = (await res.json())['src/main.tsx'];
        if (!entry?.isEntry || !/^assets\/[\w-]+\.js$/.test(entry.file) ||
            !entry.css?.length || !entry.css.every(path => /^assets\/[\w-]+\.css$/.test(path))) throw new Error();
        const [module] = await Promise.all([
            import('/lead-ui/' + entry.file),
            ...entry.css.map(path => stylesheet('/lead-ui/' + path))
        ]);
        return module;
    }
    async function render(token, route, identifier = null) {
        const isQR = route === 'check-in';
        const id = isQR ? null : identifier;
        const key = isQR ? 'portal' : route;
        const node = el('div', route === 'leads' ? 'dk-leads' : 'dk-workspace');
        node.dataset.reactRoute = route;
        node.setAttribute('aria-label', (menu.find(item => item[0] === key)?.[1] || 'Quản lý') + ' · Giao diện mới');
        node.textContent = 'Đang mở giao diện…';
        setActiveNavigation(key);
        if (!isQR) pushRoute(route, id);
        show(node);
        const view = active = { state:'clean', url:location.href };
        window.addEventListener('beforeunload', beforeUnload);
        const current = () => active === view && token === loadId;
        const legacy = async (failed = false) => {
            if (!current() || !await leave()) return;
            const url = new URL(location.href);
            url.searchParams.set('ui', 'razor');
            history.replaceState(null,'',url);
            await openRoute(key);
            if (failed) notice('Không tải được giao diện mới. Đã trở về giao diện cũ.', true);
        };
        const go = async path => {
            if (!current()) return;
            const [,next,nextId] = path.match(/^([a-z-]+)(?:\/(\d+))?$/) ?? [];
            if (!visible().includes(next) || (nextId && !Number.isSafeInteger(Number(nextId)))) return;
            if (!await leave()) return;
            if (isQR) history.replaceState(null, '', '#/' + path);
            else pushRoute(next, nextId);
            void openRoute(key);
        };
        try {
            assets ??= load();
            const module = await assets;
            if (!current()) return;
            const mount = await module.prepare(group(route));
            if (!current()) return;
            const host = {
                unified: unifiedWorkspace(), id, csrf: app.dataset.csrf, states:meta.leadStates ?? [], services:meta.services ?? [], label, date,
                menu:visible(), modules:typeof v3Modules === 'undefined' ? [] : Array.from(v3Modules),
                role:me.role, userId:me.id, me:{...me}, meta:{...meta}, go,
                guide:route === 'guide' ? {initial:guideTopic,groups:navigationGroups,topics:topics.filter(canOpenGuide)} : undefined,
                query:{ q:leadQuery, status:leadState, page:leadPage, filters:{ ...leadFilters } },
                remember(query) {
                    if (!current()) return;
                    leadQuery = query.q; leadPage = query.page; leadState = query.status;
                    leadFilters = { ...query.filters };
                },
                open: record => void go('leads/' + record),
                list: () => void go('leads'),
                legacy: () => void legacy(),
                guard: value => { if (current()) view.state = value; },
                expired() {
                    if (!current()) return;
                    view.state = 'clean';
                    const explicitMode = new URLSearchParams(location.search).get('ui') === 'react' ? '?ui=react' : '';
                    location.assign('/Login' + explicitMode + location.hash);
                }
            };
            view.unmount = mount(node, { host, route, id:String(identifier ?? '') });
        } catch {
            assets = null;
            await legacy(true);
        }
    }
    return { enabled, leave, render, ownsContent: () => active !== null };
}
