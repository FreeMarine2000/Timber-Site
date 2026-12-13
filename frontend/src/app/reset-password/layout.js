// The page itself is a client component, so its title is set here.
export const metadata = {
  title: 'Choose a new password',
  robots: { index: false },
  // The address carries a token or order reference: never send it to other
  // sites. 'same-origin', not 'no-referrer': with no-referrer a browser may send
  // "Origin: null" on this page's own API POSTs, which the CSRF check refuses.
  referrer: 'same-origin',
};

export default function Layout({ children }) {
  return children;
}
