/**
 * Subdomains that would collide with app routes (/<subdomain> is the public page and
 * routes are case-insensitive, e.g. /pharmacy would open the pharmacy portal).
 */
export const RESERVED_SUBDOMAINS = [
  'admin', 'api', 'app', 'auth', 'carnet', 'claim-invitation', 'clinic', 'demo', 'display', 'displaydoctor', 'doc',
  'doctor', 'entraide', 'f', 'healthlibrary', 'internal', 'invitations', 'joinus', 'lab', 'login', 'm', 'noaccess',
  'notifications', 'our-clinics', 'ourclinics', 'partnership-terms', 'pharmacy', 'privacy', 'public', 'r', 'radiology',
  'restore', 'search', 'signup', 'static', 'subscription', 'terms', 'ticket', 'track', 'user', 'verify', 'www',
];
