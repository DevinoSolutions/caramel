/**
 * The page a Firefox install without site access starts on (background.js
 * firefoxFirstPageUrl). It has to be a page of the extension: without that access no
 * script of ours runs on any website, our own /welcome included, and a website
 * can never ask for it.
 */
import { startSiteAccessPage } from '../../site-access.js'

startSiteAccessPage(document, window.location)
