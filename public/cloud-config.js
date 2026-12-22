// Nilai di file ini boleh ikut terpaket di aplikasi desktop.
// Untuk mengaktifkan akun AFES cloud, ubah apiBase ke origin HTTPS API yang sudah dideploy
// (contoh bentuk URL: https://api.afesstudio.com, tanpa akhiran /v1).
// googleClientId harus berupa OAuth Web client ID dari project Google Cloud produksi.
// Biarkan kosong sampai domain, HTTPS, CORS, dan OAuth server sudah siap.
// Jangan masukkan secret OAuth, database password, Paddle secret, atau API key AI di sini.
globalThis.AFES_CLOUD_CONFIG = Object.freeze({
  apiBase: '',
  googleClientId: '',
});
