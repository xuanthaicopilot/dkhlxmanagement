'use strict';
{
    // Carry only ordinary deep links across the server login. For a check-in
    // preserve the fragment on the form (never sent by HTTP), never in storage.
    const params = new URLSearchParams(location.search);
    const value = params.get('ui'), returnUrl = params.get('ReturnUrl');
    const mode = value === 'react' || value === 'razor' ? value :
        returnUrl === '/?ui=react' ? 'react' : returnUrl === '/?ui=razor' ? 'razor' : '';
    sessionStorage.removeItem('dkhlx.returnRoute');
    sessionStorage.removeItem('dkhlx.returnUi');
    if (/^#\/check-in\/[A-Za-z0-9_-]{30,512}$/.test(location.hash)) {
        const form = document.querySelector('.login-form');
        if (form) form.action = '/Login' + location.search + location.hash;
        if (mode) sessionStorage.setItem('dkhlx.returnUi', mode);
    } else if (!location.hash.startsWith('#/check-in/') && /^#\/[a-z-]+(?:\/\d+)?$/.test(location.hash)) {
        sessionStorage.setItem('dkhlx.returnRoute', location.hash);
        if (mode) sessionStorage.setItem('dkhlx.returnUi', mode);
    } else if (mode && !location.hash) {
        sessionStorage.setItem('dkhlx.returnUi', mode);
    }
}
