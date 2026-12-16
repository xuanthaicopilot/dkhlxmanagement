'use strict';
{
    // Carry only ordinary deep links across the server login. For a check-in
    // preserve the fragment on the form (never sent by HTTP), never in storage.
    const params = new URLSearchParams(location.search);
    const pilot = params.get('ui') === 'react' || params.get('ReturnUrl') === '/?ui=react';
    sessionStorage.removeItem('dkhlx.returnRoute');
    sessionStorage.removeItem('dkhlx.returnUi');
    if (/^#\/check-in\/[A-Za-z0-9_-]{30,512}$/.test(location.hash)) {
        const form = document.querySelector('.login-form');
        if (form) form.action = '/Login' + location.search + location.hash;
        if (pilot) sessionStorage.setItem('dkhlx.returnUi', 'react');
    } else if (!location.hash.startsWith('#/check-in/') && /^#\/[a-z-]+(?:\/\d+)?$/.test(location.hash)) {
        sessionStorage.setItem('dkhlx.returnRoute', location.hash);
        if (pilot) sessionStorage.setItem('dkhlx.returnUi', 'react');
    } else if (pilot && !location.hash) {
        sessionStorage.setItem('dkhlx.returnUi', 'react');
    }
}
