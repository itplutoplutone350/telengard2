import './globals.css';
export const metadata = {
  title: 'Telengard - BASIC Interpreter',
  description: 'Run the Telengard BASIC listing in the browser',
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', background: '#0b0b0b', color: '#d9f99d' }}>
        {children}
      </body>
    </html>
  );
}
