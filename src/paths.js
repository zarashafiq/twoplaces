// Which pages speak in the present tense about the product, and which do not.
// A blog post from 2023 saying "4,000 subscribers" is not a contradiction of today's home page,
// and a docs page showing "{{ name }}" is explaining a template, not leaking one.

const DATED = /(^|\/)(blog|changelog|news|press|releases?|release-notes|updates?|posts?|articles?|stories|case-stud(y|ies)|customers?|testimonials?|reviews?|podcast|newsletter|archive|wall-of-love)(\/|$)/i;
const DOCS = /(^|\/)(docs?|documentation|guides?|help|support|api|reference|learn|tutorials?|academy|kb|wiki|handbook|legal|terms|privacy|security)(\/|$)/i;
const PRICING = /(^|\/)(pricing|prices?|plans?|upgrade|billing|subscribe|buy)(\/|$)/i;

const path = (url) => new URL(url).pathname;
export const isDatedPage = (url) => DATED.test(path(url));
export const isDocsPage = (url) => DOCS.test(path(url));
export const isPricingPage = (url) => PRICING.test(path(url));
