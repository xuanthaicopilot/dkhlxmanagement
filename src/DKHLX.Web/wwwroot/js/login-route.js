'use strict';
if(/^#\/(?:[a-z-]+(?:\/\d+)?|check-in\/[A-Za-z0-9_-]{30,512})$/.test(location.hash))
    sessionStorage.setItem('dkhlx.returnRoute',location.hash);
