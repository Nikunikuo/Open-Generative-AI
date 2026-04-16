import './globals.css';

export const metadata = {
  title: 'Imagen Studio — Google Imagen 3',
  description: 'Text-to-image with Google Imagen 3 (Gemini API). Server uses GEMINI_API_KEY only.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
