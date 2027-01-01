const dev = process.env.NODE_ENV === 'development';

export default {
  agentRules: false,
  experimental: {agentUpgrade: false, serverActions: {bodySizeLimit: '6mb'}},
  // Chạy trên máy thì trang chủ là trang admin; trên web trang chủ là trang giới thiệu trung lập, thiệp nằm ở /c/<token>
  redirects: async () => dev ? [{source: '/', destination: '/admin', permanent: false}] : [],
  rewrites: async () => [{source: '/c/:token', destination: '/index.html?c=:token'}],
  headers: async () => [{source: '/admin/:path*', headers: [{key: 'X-Frame-Options', value: 'DENY'}]}],
};
