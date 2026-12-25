// Every page: "Sign in" → "Account" in the header when this browser has a session.
// Pages without account features skip the request when nobody has signed in on this browser.
import { initHeader, maybeSignedIn } from './lib.js';

if (maybeSignedIn()) initHeader();

// Phones: the menu is one sideways-scrolling row, so bring the current page's tab into view.
const nav = document.querySelector('.main-nav');
const here = nav && nav.querySelector('[aria-current]');
if (here && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = here.offsetLeft - nav.offsetLeft - (nav.clientWidth - here.offsetWidth) / 2;
