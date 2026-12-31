export const metadata = {title: 'Admin thiệp sinh nhật ITUS', robots: {index: false}, icons: '/assets/itus-logo.png'};

export default function Layout({children}) {
  return (
    <html lang="vi">
      <head>
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;600;700&display=swap&subset=vietnamese" />
      </head>
      <body>{children}</body>
    </html>
  );
}
