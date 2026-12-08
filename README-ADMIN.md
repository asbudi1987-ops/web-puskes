# Panel admin Puskesmas Siring Betik

Website ini menggunakan server Node.js tanpa paket tambahan. Panel admin menyimpan postingan di `data/posts.json`, lalu menampilkannya pada bagian **Informasi Kesehatan**.

## Menjalankan di Windows

1. Pastikan Node.js tersedia di komputer.
2. Buka PowerShell pada folder `outputs`.
3. Jalankan perintah berikut. PowerShell akan meminta kata sandi secara tersembunyi; gunakan minimal 12 karakter.

```powershell
$secure = Read-Host 'Buat kata sandi admin' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try { $env:PUSKESMAS_ADMIN_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr); node .\server.js }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); Remove-Item Env:PUSKESMAS_ADMIN_PASSWORD -ErrorAction SilentlyContinue }
```

4. Buka alamat yang ditampilkan server. Halaman publik berada di `http://127.0.0.1:8000/`; panel admin berada di `http://127.0.0.1:8000/admin`.
5. Nama pengguna awal adalah `admin`. Gunakan kata sandi yang Anda buat pada langkah 3.

Tekan `Ctrl+C` pada PowerShell untuk menghentikan server. Postingan tetap tersimpan di `data/posts.json` ketika server dihentikan.

## Catatan penggunaan

- Panel admin mendukung pembuatan, pengeditan, dan penghapusan postingan, dengan kategori **Informasi Kesehatan** atau **Kegiatan Puskesmas**.
- Server hanya mendengarkan di komputer lokal secara bawaan. Pengunjung lain tidak dapat membuka situs dari internet sebelum website dipasang pada layanan hosting yang mendukung Node.js.
- Sebelum memasang ke internet, gunakan HTTPS, atur kata sandi admin yang kuat, dan siapkan pencadangan untuk `data/posts.json`.
