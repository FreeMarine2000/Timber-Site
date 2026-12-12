// The page itself is a client component, so its title is set here.
export const metadata = {
  title: 'Your order',
  robots: { index: false },
  // The address carries a token or order reference: never send it to other sites.
  referrer: 'no-referrer',
};

export default function Layout({ children }) {
  return children;
}
