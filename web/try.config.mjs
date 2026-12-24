export default {
  name: 'Keystone', title: 'Keystone, running in your browser', site: 'https://iseetpanja212.github.io/keystone/try.html', icon: 'favicon.svg',
  description: 'The Keystone app in a browser tab. Open a Primavera P6 .xer file and get the DCMA 14-point assessment. Your file is never uploaded.',
  store: 'https://apps.microsoft.com/detail/9NBTJ1FRGWX7', ui: 'desktop/ui/',
  csp: "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'",
  words: [
    ['Nothing leaves this computer. Reports are saved next to your file, or in Documents\\Keystone if you drop one in.', 'Your file is read in this tab and never uploaded.'],
    ['Follow Windows', 'Follow this computer'],
  ],
};
