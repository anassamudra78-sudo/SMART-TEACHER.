// ============================================================================
// MODUL TERPADU: SMART GATEWAY UNIVERSAL STATION
// ============================================================================
(function () {
    const URL_GATEWAY_PUSAT = "https://script.google.com/macros/s/AKfycbzcHLMR_oS83RcSUucJ5PWEkD7MxIAkNf_vQ-tDOHaUeJ-AelGf0KmPZTCW9EGyEHxJ/exec";

    let gtwCurrentMode = 'absen';
    let gtwScanCount = 0;
    let gtwIsEnrolling = false;
    let gtwEnrollTargetId = "";
    let gtwFaceMatcher = null;
    let gtwGlobalDataWajah = [];
    let gtwActiveFacingMode = "user";
    let gtwHtml5QrCodeInstance = null;
    let gtwFaceInterval = null;
    let gtwVideoCheckInterval = null;
    let gtwIsSwitchingCam = false;
    let gtwLastScanned = null;
    let gtwFaceScanned = false;
    let gtwAudioCtx = null;
    let gtwSuaraIndoTerpilih = null;

    let gtwAntreanKirimCloud = JSON.parse(localStorage.getItem('gateway_pending_queue') || '[]');
    let gtwSedangKirimCloud = false;

    function gtwEscapeHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function gtwGetWorkspace() {
        const sekolahDb = (typeof AppState !== 'undefined' && AppState.db && AppState.db.sekolah) ? AppState.db.sekolah : {};
        if (typeof getActiveWorkspace === 'function') {
            const ws = getActiveWorkspace();
            if (ws) {
                return {
                    npsn: String(ws.npsn || sekolahDb.npsn || '').trim(),
                    nama: String(ws.nama || sekolahDb.nama || 'UNIVERSAL STATION').trim()
                };
            }
        }
        try {
            const listWs = JSON.parse(localStorage.getItem('ST_WORKSPACES') || '[]');
            const activeId = localStorage.getItem('ST_ACTIVE_WS_ID');
            const found = listWs.find(w => String(w.id) === String(activeId)) || listWs[0];
            if (found) {
                return {
                    npsn: String(found.npsn || sekolahDb.npsn || '').trim(),
                    nama: String(found.nama || sekolahDb.nama || 'UNIVERSAL STATION').trim()
                };
            }
        } catch (e) {}

        const labelEl = document.getElementById('label-ruang-kerja');
        return {
            npsn: String(sekolahDb.npsn || '').trim(),
            nama: String((labelEl && labelEl.textContent) || sekolahDb.nama || 'UNIVERSAL STATION').trim()
        };
    }

    function gtwInjectStyle() {
        if (document.getElementById('gtw-integrated-style')) return;
        const style = document.createElement('style');
        style.id = 'gtw-integrated-style';
        style.textContent = `
            #smart-gateway-overlay { font-family: 'Inter', sans-serif; }
            .gtw-scan-line {
                width: 100%; height: 2px;
                background: rgba(16, 185, 129, 0.5);
                box-shadow: 0 0 10px rgba(16, 185, 129, 0.8);
                position: absolute; animation: gtwScanAnim 3s infinite linear;
            }
            @keyframes gtwScanAnim {
                0% { top: 0; opacity: 0; }
                10% { opacity: 1; }
                90% { opacity: 1; }
                100% { top: 100%; opacity: 0; }
            }
            #gtw-videoFeed,
            #gtw-videoFeed > div {
                position: absolute !important;
                inset: 0 !important;
                width: 100% !important;
                height: 100% !important;
                overflow: hidden !important;
            }
            #gtw-videoFeed {
                opacity: 0;
                transition: opacity 0.25s ease;
            }
            #gtw-videoFeed.gtw-ready {
                opacity: 1;
            }
            #gtw-videoFeed canvas {
                position: absolute !important;
                top: 0 !important;
                left: 0 !important;
                width: 100% !important;
                height: 100% !important;
                pointer-events: none;
                z-index: 20;
            }
            #gtw-videoFeed video {
                width: 100% !important;
                height: 100% !important;
                object-fit: cover !important;
                object-position: center !important;
            }
            .gtw-mode-btn { transition: all 0.3s ease; }
            .gtw-mode-active {
                background: rgba(16, 185, 129, 0.2);
                border: 1px solid rgb(16, 185, 129);
                color: rgb(52, 211, 153);
                box-shadow: inset 0 0 10px rgba(16, 185, 129, 0.2);
            }
            .gtw-mode-inactive {
                background: rgba(30, 41, 59, 0.8);
                border: 1px solid rgba(51, 65, 85, 0.5);
                color: rgb(148, 163, 184);
            }
            @media (max-width: 1023px) {
                .gtw-mode-btn { flex: 1; justify-content: center; padding: 0.5rem 0.75rem !important; font-size: 0.75rem !important; }
            }
        `;
        document.head.appendChild(style);
    }

    function gtwMuatLibrary(url, cekSiap) {
        return new Promise((resolve, reject) => {
            if (cekSiap()) return resolve();
            const lama = document.querySelector(`script[src="${url}"]`);
            if (lama) {
                lama.addEventListener('load', resolve);
                lama.addEventListener('error', reject);
                return;
            }
            const sc = document.createElement('script');
            sc.src = url;
            sc.crossOrigin = 'anonymous';
            sc.onload = resolve;
            sc.onerror = () => reject(new Error('Gagal memuat: ' + url));
            document.head.appendChild(sc);
        });
    }

    // ==========================================
    // MESIN SUARA NATURAL & KAMUS FONETIK
    // ==========================================
    function gtwMuatSuaraIndonesia() {
        if (!('speechSynthesis' in window)) return;
        const daftar = window.speechSynthesis.getVoices();
        if (daftar && daftar.length > 0) {
            gtwSuaraIndoTerpilih =
                daftar.find(s => /^id[-_]ID$/i.test(s.lang) && !s.localService) ||
                daftar.find(s => /^id[-_]ID$/i.test(s.lang)) ||
                daftar.find(s => /id|ind/i.test(s.lang) || /indonesia/i.test(s.name)) ||
                null;
        }
    }

    if ('speechSynthesis' in window) {
        gtwMuatSuaraIndonesia();
        window.speechSynthesis.onvoiceschanged = gtwMuatSuaraIndonesia;
    }

    function gtwGetAudioCtx() {
        if (!gtwAudioCtx) gtwAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (gtwAudioCtx.state === 'suspended') gtwAudioCtx.resume();
        return gtwAudioCtx;
    }

    function gtwPancingSuaraSenyap() {
        try { gtwGetAudioCtx(); } catch (e) {}
        if (!('speechSynthesis' in window)) return;
        gtwMuatSuaraIndonesia();
        window.speechSynthesis.cancel();
        window.speechSynthesis.resume();

        const pemancing = new SpeechSynthesisUtterance(" ");
        pemancing.lang = 'id-ID';
        if (gtwSuaraIndoTerpilih) pemancing.voice = gtwSuaraIndoTerpilih;
        pemancing.volume = 0;
        window.gtwCurrentUtterance = pemancing;
        window.speechSynthesis.speak(pemancing);
    }

    function gtwSiapkanTeksPelafalan(namaAsli) {
        if (!namaAsli) return "";
        let teks = String(namaAsli)
            .toLowerCase()
            .replace(/[’'`]/g, '')
            .replace(/[^a-z0-9\s]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();

        teks = teks
            .replace(/(^|\s)m(?=\s|$)/g, '$1muhammad')
            .replace(/(^|\s)muh(?=\s|$)/g, '$1muhammad')
            .replace(/(^|\s)moh(?=\s|$)/g, '$1mohammad')
            .replace(/(^|\s)abd(?=\s|$)/g, '$1abdul')
            .replace(/(^|\s)ach(mad)?(?=\s|$)/g, '$1ahmad');

        teks = teks
            .replace(/sh/g, 's')
            .replace(/dz/g, 'z')
            .replace(/ts/g, 's')
            .replace(/q/g, 'k')
            .replace(/\beqy\b/g, 'eki')
            .replace(/\s+/g, ' ')
            .trim();

        return teks;
    }

    function gtwPanggilNamaSiswa(namaLengkap) {
        if (!('speechSynthesis' in window) || !namaLengkap) return;
        gtwMuatSuaraIndonesia();
        window.speechSynthesis.cancel();
        window.speechSynthesis.resume();

        const teksSuara = gtwSiapkanTeksPelafalan(namaLengkap);
        if (!teksSuara) return;

        const buatUtterance = (pakaiVoiceKhusus) => {
            const u = new SpeechSynthesisUtterance(teksSuara + ".");
            u.lang = 'id-ID';
            if (pakaiVoiceKhusus && gtwSuaraIndoTerpilih) u.voice = gtwSuaraIndoTerpilih;
            u.pitch = 1.0;
            u.rate = 0.96;
            u.volume = 1.0;
            u.onerror = () => {
                if (pakaiVoiceKhusus) {
                    const cadangan = buatUtterance(false);
                    window.gtwCurrentUtterance = cadangan;
                    window.speechSynthesis.speak(cadangan);
                }
            };
            return u;
        };

        const suaraAI = buatUtterance(true);
        window.gtwCurrentUtterance = suaraAI;

        setTimeout(() => {
            window.speechSynthesis.resume();
            window.speechSynthesis.speak(suaraAI);
        }, 250);
    }

    // ==========================================
    // SINKRONISASI LOKAL & ANTREAN CLOUD
    // ==========================================
    function gtwSinkronLokalSmartTeacher(nisSiswa) {
        try {
            if (typeof AppState === 'undefined' || !AppState.db) return;
            const siswa = (AppState.db.siswa || []).find(s => String(s.nis).trim() === String(nisSiswa).trim());
            if (!siswa) return;

            const now = new Date();
            const tglHariIni = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
            if (!Array.isArray(AppState.db.absensi)) AppState.db.absensi = [];

            const idx = AppState.db.absensi.findIndex(
                a => String(a.siswaId) === String(siswa.id) && a.tanggal === tglHariIni && String(a.kelasId) === String(siswa.kelasId)
            );
            if (idx >= 0) {
                AppState.db.absensi[idx].status = 'H';
            } else {
                AppState.db.absensi.push({
                    id: 'abs_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
                    siswaId: siswa.id,
                    kelasId: siswa.kelasId,
                    tanggal: tglHariIni,
                    status: 'H'
                });
            }
            if (typeof saveDatabase === 'function') saveDatabase(true);
            else if (typeof saveData === 'function') saveData();
        } catch (e) {
            console.log('Sinkron lokal absensi:', e);
        }
    }

    function gtwSimpanAntreanLokal() {
        localStorage.setItem('gateway_pending_queue', JSON.stringify(gtwAntreanKirimCloud));
    }

    async function gtwProsesAntreanCloud() {
        if (gtwSedangKirimCloud || gtwAntreanKirimCloud.length === 0) return;
        gtwSedangKirimCloud = true;

        while (gtwAntreanKirimCloud.length > 0) {
            const item = gtwAntreanKirimCloud[0];
            const logEl = document.getElementById(item.logId);

            try {
                const urlKirim = `${URL_GATEWAY_PUSAT}?action=insertLog&qr=${encodeURIComponent(item.qrFull)}&metode=${encodeURIComponent(item.metode)}&npsn=${encodeURIComponent(item.npsn)}`;
                const resp = await fetch(urlKirim, { method: 'GET', redirect: 'follow', cache: 'no-store' });
                const textResp = await resp.text();
                let hasil = {};
                try { hasil = JSON.parse(textResp); } catch (e) { hasil = { status: 'sukses' }; }

                if (hasil.status === 'sibuk') {
                    await new Promise(r => setTimeout(r, 1500));
                    continue;
                }
                if (hasil.status === 'gagal') {
                    throw new Error(hasil.pesan || 'Ditolak server');
                }

                gtwAntreanKirimCloud.shift();
                gtwSimpanAntreanLokal();

                if (logEl) {
                    logEl.className = "bg-slate-700/50 border border-emerald-500/30 rounded-xl p-4 flex items-center gap-4 transform transition-all duration-300 shadow-md";
                    const iconEl = document.getElementById(`icon_${item.logId}`);
                    const teksEl = document.getElementById(`teks_${item.logId}`);
                    const waktuEl = document.getElementById(`waktu_${item.logId}`);
                    if (iconEl) {
                        iconEl.className = "w-12 h-12 rounded-full bg-emerald-500 flex items-center justify-center text-white font-bold shadow-lg shadow-emerald-500/30";
                        iconEl.innerHTML = `<i class="fa-solid fa-check-double text-xl"></i>`;
                    }
                    if (teksEl) {
                        teksEl.className = "text-emerald-400 text-[11px] font-bold";
                        teksEl.innerHTML = `NIS: ${gtwEscapeHtml(item.nis)} &nbsp;|&nbsp; KELAS: ${gtwEscapeHtml(item.kelas)} &nbsp;•&nbsp; TERSIMPAN`;
                    }
                    if (waktuEl) waktuEl.className = "text-emerald-400 font-black text-lg";
                }
                gtwScanCount++;
                const totalScanEl = document.getElementById('gtw-total-scan');
                if (totalScanEl) totalScanEl.textContent = `${gtwScanCount} Hadir`;

            } catch (error) {
                const teksEl = document.getElementById(`teks_${item.logId}`);
                if (teksEl) {
                    teksEl.className = "text-amber-400 text-[11px] font-bold animate-pulse";
                    teksEl.innerHTML = `<i class="fa-solid fa-rotate mr-1"></i> MENUNGGU SINYAL (ANTREAN: ${gtwAntreanKirimCloud.length})...`;
                }
                await new Promise(r => setTimeout(r, 3000));
            }
        }
        gtwSedangKirimCloud = false;
    }

    window.addEventListener('online', () => {
        if (gtwAntreanKirimCloud.length > 0) gtwProsesAntreanCloud();
    });

    function gtwTambahLogKehadiran(qrData, metode = "QR") {
        const logContainer = document.getElementById('gtw-log-container');
        if (!logContainer) return;

        const ws = gtwGetWorkspace();
        const sekarang = new Date();
        const waktu = sekarang.getHours().toString().padStart(2, '0') + ':' + sekarang.getMinutes().toString().padStart(2, '0');
        const parts = String(qrData).split('|');
        const nis = (parts[0] || qrData).trim();
        const nama = (parts[1] || "Siswa").trim();
        const kelas = (parts[2] || "-").trim();
        const logId = 'gtw_log_' + Date.now() + '_' + Math.floor(Math.random() * 1000);

        const logItem = document.createElement('div');
        logItem.id = logId;
        logItem.className = "bg-slate-700/50 border border-amber-500/30 rounded-xl p-4 flex items-center gap-4 transform transition-all duration-300 shadow-md";
        logItem.innerHTML = `
            <div id="icon_${logId}" class="w-12 h-12 rounded-full bg-amber-500 flex items-center justify-center text-white font-bold shadow-lg shadow-amber-500/30"><i class="fa-solid fa-spinner fa-spin text-xl"></i></div>
            <div class="flex-1 min-w-0">
                <h3 class="font-black text-white text-md uppercase tracking-wide truncate">${gtwEscapeHtml(nama)}</h3>
                <p id="teks_${logId}" class="text-amber-400 text-[11px] font-bold animate-pulse">MENGIRIM KE CLOUD...</p>
            </div>
            <div class="text-right shrink-0">
                <p id="waktu_${logId}" class="text-amber-400 font-black text-lg">${waktu}</p>
                <p class="text-slate-400 text-[9px] uppercase font-bold tracking-wider">via ${gtwEscapeHtml(metode)}</p>
            </div>
        `;
        logContainer.insertBefore(logItem, logContainer.firstChild);

        try { new Audio('https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3').play().catch(() => {}); } catch (e) {}
        gtwPanggilNamaSiswa(nama);
        gtwSinkronLokalSmartTeacher(nis);

        gtwAntreanKirimCloud.push({
            logId: logId,
            qrFull: String(qrData).trim(),
            nis: nis,
            kelas: kelas,
            metode: metode,
            npsn: ws.npsn
        });
        gtwSimpanAntreanLokal();
        gtwProsesAntreanCloud();
    }

    function gtwTolakAbsenGanda(qrData) {
        const parts = String(qrData).split('|');
        const nama = parts[1] || "Siswa";
        const oldToast = document.getElementById('gtw-toast-ganda');
        if (oldToast) oldToast.remove();

        const toast = document.createElement('div');
        toast.id = 'gtw-toast-ganda';
        toast.className = "fixed top-6 left-1/2 transform -translate-x-1/2 bg-slate-950/90 backdrop-blur-xl border border-rose-500/50 text-white px-6 py-4 rounded-3xl shadow-[0_15px_40px_rgba(225,29,72,0.4)] z-[10050] flex items-center gap-4 transition-all duration-500 translate-y-[-150%] opacity-0";
        toast.innerHTML = `
            <div class="w-12 h-12 rounded-full bg-rose-500/20 flex items-center justify-center border border-rose-500/40 shrink-0">
                <i class="fa-solid fa-hand text-rose-400 text-2xl animate-pulse"></i>
            </div>
            <div class="text-left flex-1 min-w-[200px]">
                <h3 class="font-black text-[11px] tracking-widest text-rose-400 uppercase">Telah Hadir Hari Ini</h3>
                <p class="text-base font-bold text-white truncate">${gtwEscapeHtml(nama)}</p>
            </div>
        `;
        document.body.appendChild(toast);

        requestAnimationFrame(() => {
            toast.classList.remove('translate-y-[-150%]', 'opacity-0');
            toast.classList.add('translate-y-0', 'opacity-100');
        });

        try {
            const ctx = gtwGetAudioCtx();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sawtooth';
            osc.frequency.value = 150;
            gain.gain.setValueAtTime(0.2, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + 0.3);
        } catch (e) {}

        setTimeout(() => {
            toast.classList.remove('translate-y-0', 'opacity-100');
            toast.classList.add('translate-y-[-150%]', 'opacity-0');
            setTimeout(() => toast.remove(), 500);
        }, 3000);
    }

    // ==========================================
    // MODE ABSEN VS DAFTAR WAJAH
    // ==========================================
    window.gtwSwitchMode = function (mode) {
        gtwCurrentMode = mode;
        const btnAbsen = document.getElementById('gtw-btn-mode-absen');
        const btnDaftar = document.getElementById('gtw-btn-mode-daftar');
        const judulKamera = document.getElementById('gtw-teks-kamera-judul');
        const teksJudul = document.getElementById('gtw-teks-mode-judul');
        const btnInfoWajah = document.getElementById('gtw-btn-info-wajah');
        const panelPendaftaran = document.getElementById('gtw-panel-pendaftaran');
        const pesanAbsen = document.getElementById('gtw-pesan-mode-absen');

        if (mode === 'absen') {
            btnAbsen.className = "gtw-mode-btn gtw-mode-active px-5 py-2 rounded-lg font-bold text-sm flex items-center gap-2";
            btnDaftar.className = "gtw-mode-btn gtw-mode-inactive px-5 py-2 rounded-lg font-bold text-sm flex items-center gap-2 hover:bg-slate-700/50";
            judulKamera.innerHTML = '<i class="fa-solid fa-camera text-emerald-400 mr-1.5"></i><span class="sm:hidden">Pemindai Wajah</span><span class="hidden sm:inline">Pemindai Wajah Harian</span>';
            teksJudul.innerText = "UNIVERSAL STATION (MODE ABSENSI)";
            teksJudul.className = "text-emerald-400 font-semibold text-[10px] lg:text-sm tracking-wider uppercase truncate mt-0.5";

            btnInfoWajah.style.display = 'none';
            panelPendaftaran.style.display = 'none';
            pesanAbsen.style.display = 'flex';
        } else {
            btnDaftar.className = "gtw-mode-btn gtw-mode-active px-5 py-2 rounded-lg font-bold text-sm flex items-center gap-2 !border-blue-500 !bg-blue-500/20 !text-blue-400 !shadow-[inset_0_0_10px_rgba(59,130,246,0.2)]";
            btnAbsen.className = "gtw-mode-btn gtw-mode-inactive px-5 py-2 rounded-lg font-bold text-sm flex items-center gap-2 hover:bg-slate-700/50";
            judulKamera.innerHTML = '<i class="fa-solid fa-user-plus text-blue-400 mr-1.5"></i><span class="sm:hidden">Daftar Wajah Baru</span><span class="hidden sm:inline">Mode Pendaftaran Wajah Baru</span>';
            teksJudul.innerText = "UNIVERSAL STATION (MODE PENDAFTARAN)";
            teksJudul.className = "text-blue-400 font-semibold text-[10px] lg:text-sm tracking-wider uppercase truncate mt-0.5";

            btnInfoWajah.style.display = 'flex';
            panelPendaftaran.style.display = 'flex';
            pesanAbsen.style.display = 'none';
        }
    };

    window.gtwMulaiDaftarWajah = function () {
        const inputId = document.getElementById('gtw-input-enroll-id').value;
        if (!inputId) return;
        gtwEnrollTargetId = inputId;
        gtwIsEnrolling = true;

        const btnRekam = document.getElementById('gtw-btn-rekam');
        btnRekam.innerHTML = `<i class="fa-solid fa-spinner fa-spin mr-2"></i> MENATAP KAMERA...`;
        btnRekam.className = "bg-amber-500 text-white font-bold py-2.5 px-6 rounded-xl transition-transform shadow-lg text-xs";
    };

    async function gtwKirimSidikWajahKePusat(idSiswa, descriptor) {
        const ws = gtwGetWorkspace();
        const arrayWajah = Array.from(descriptor).map(n => parseFloat(n.toFixed(4)));
        const dataString = JSON.stringify(arrayWajah);

        try {
            await fetch(`${URL_GATEWAY_PUSAT}?action=enrollFace&id=${encodeURIComponent(idSiswa)}&npsn=${encodeURIComponent(ws.npsn)}&faceData=${encodeURIComponent(dataString)}`, {
                method: 'GET',
                mode: 'no-cors'
            });
            alert(`Sidik Wajah untuk ID: ${idSiswa} berhasil dikirim ke Pusat!`);
            await gtwMuatDaftarWajah();
        } catch (err) {
            alert("Gagal mengirim data wajah ke Pusat. Periksa koneksi internet!");
        }
    }

  async function gtwMuatDaftarWajah() {
        const ws = gtwGetWorkspace();
        const infoWajah = document.getElementById('gtw-info-wajah-terdaftar');
        try {
            if (infoWajah) infoWajah.innerText = "Memuat database...";
            const response = await fetch(`${URL_GATEWAY_PUSAT}?action=getFaces&npsn=${encodeURIComponent(ws.npsn)}&t=${Date.now()}`, {
                method: 'GET',
                redirect: "follow",
                cache: "no-store"
            });
            const dataWajah = await response.json();
            gtwGlobalDataWajah = dataWajah || [];

            if (gtwGlobalDataWajah.length > 0) {
                const labeledDescriptors = [];
                for (const data of gtwGlobalDataWajah) {
                    if (data.descriptor) {
                        const descriptorArray = new Float32Array(JSON.parse(data.descriptor));
                        labeledDescriptors.push(new faceapi.LabeledFaceDescriptors(String(data.id), [descriptorArray]));
                    }
                }
                if (labeledDescriptors.length > 0) {
                    gtwFaceMatcher = new faceapi.FaceMatcher(labeledDescriptors, 0.38);
                    if (infoWajah) infoWajah.innerHTML = `${labeledDescriptors.length} Wajah Terdaftar`;
                } else {
                    gtwFaceMatcher = null;
                    if (infoWajah) infoWajah.innerHTML = `0 Wajah Terdaftar`;
                }
            } else {
                gtwFaceMatcher = null;
                if (infoWajah) infoWajah.innerHTML = `0 Wajah Terdaftar`;
            }
        } catch (error) {
            gtwFaceMatcher = null;
            if (infoWajah) infoWajah.innerHTML = `0 Wajah Terdaftar`;
        }
    }

    // Cek apakah posisi wajah sudah menghadap lurus ke kamera (bukan menoleh samping saat baru jalan mendekat)
    function gtwCekWajahHadapLurus(landmarks) {
        if (!landmarks || !Array.isArray(landmarks.positions) || landmarks.positions.length < 46) return true;
        const pos = landmarks.positions;
        const mataKiriX = (pos[36].x + pos[39].x) / 2;
        const mataKananX = (pos[42].x + pos[45].x) / 2;
        const tengahMataX = (mataKiriX + mataKananX) / 2;
        const jarakMata = Math.abs(mataKananX - mataKiriX);
        if (jarakMata < 20) return false;

        const hidungX = pos[30].x;
        const rasioMenoleh = Math.abs(hidungX - tengahMataX) / jarakMata;
        return rasioMenoleh <= 0.28;
    }

    // Pencocokan ambang 0.38 + wajib unggul jelas dibanding kandidat peringkat kedua
    function gtwCariKandidatAkurat(queryDescriptor) {
        if (!gtwFaceMatcher || !Array.isArray(gtwFaceMatcher.labeledDescriptors) || gtwFaceMatcher.labeledDescriptors.length === 0) {
            return null;
        }
        const peringkat = [];
        for (const item of gtwFaceMatcher.labeledDescriptors) {
            if (!item.descriptors || item.descriptors.length === 0) continue;
            let jarakMin = Infinity;
            for (const d of item.descriptors) {
                const jarak = faceapi.euclideanDistance(queryDescriptor, d);
                if (jarak < jarakMin) jarakMin = jarak;
            }
            peringkat.push({ label: item.label, distance: jarakMin });
        }
        if (peringkat.length === 0) return null;
        peringkat.sort((a, b) => a.distance - b.distance);

        const terbaik = peringkat[0];
        const kedua = peringkat[1] || null;

        if (terbaik.distance > 0.38) return null;

        // Jika ada kandidat lain yang jaraknya terlalu mepet (< 0.035), tahan dulu agar tidak tertukar
        if (kedua && terbaik.distance > 0.32 && (kedua.distance - terbaik.distance) < 0.035) {
            return null;
        }
        return terbaik;
    }
   let gtwFilterKelasWajah = "";

    function gtwPerbaruiMatcherLokal() {
        const infoWajah = document.getElementById('gtw-info-wajah-terdaftar');
        if (gtwGlobalDataWajah && gtwGlobalDataWajah.length > 0) {
            const labeledDescriptors = [];
            for (const data of gtwGlobalDataWajah) {
                if (data.descriptor) {
                    const descriptorArray = new Float32Array(JSON.parse(data.descriptor));
                    labeledDescriptors.push(new faceapi.LabeledFaceDescriptors(String(data.id), [descriptorArray]));
                }
            }
            if (labeledDescriptors.length > 0) {
                gtwFaceMatcher = new faceapi.FaceMatcher(labeledDescriptors, 0.38);
                if (infoWajah) infoWajah.innerHTML = `${labeledDescriptors.length} Wajah Terdaftar`;
                return;
            }
        }
        gtwFaceMatcher = null;
        if (infoWajah) infoWajah.innerHTML = `0 Wajah Terdaftar`;
    }

    window.gtwRenderListWajahModal = function () {
        const contentContainer = document.getElementById('gtw-modal-list-content');
        const infoJumlah = document.getElementById('gtw-filter-jumlah-wajah');
        const inputCari = document.getElementById('gtw-filter-cari-wajah');
        if (!contentContainer) return;

        const kataKunci = (inputCari ? inputCari.value : '').trim().toLowerCase();
        const totalSemua = Array.isArray(gtwGlobalDataWajah) ? gtwGlobalDataWajah.length : 0;

        if (totalSemua === 0) {
            if (infoJumlah) infoJumlah.textContent = '0 wajah terdaftar';
            contentContainer.innerHTML = `<p class="text-center text-slate-400 text-sm py-10">Belum ada data wajah terdaftar atau sedang dimuat...</p>`;
            return;
        }

        const hasilFilter = gtwGlobalDataWajah.filter((w) => {
            const parts = String(w.id || "").split('|');
            const nisUser = (parts[0] || '').trim().toLowerCase();
            const namaUser = (parts[1] || '').trim().toLowerCase();
            const kelasUser = (parts[2] || '').trim();

            const cocokKelas = !gtwFilterKelasWajah || kelasUser.toLowerCase() === gtwFilterKelasWajah.toLowerCase();
            const cocokCari = !kataKunci || namaUser.includes(kataKunci) || nisUser.includes(kataKunci);
            return cocokKelas && cocokCari;
        });

        if (infoJumlah) {
            infoJumlah.textContent = gtwFilterKelasWajah
                ? `Kelas ${gtwFilterKelasWajah}: ${hasilFilter.length} siswa`
                : `Menampilkan ${hasilFilter.length} dari ${totalSemua} wajah`;
        }

        if (hasilFilter.length === 0) {
            contentContainer.innerHTML = `<p class="text-center text-slate-400 text-sm py-10">Tidak ada data wajah yang cocok pada filter ini.</p>`;
            return;
        }

        contentContainer.innerHTML = hasilFilter.map((w) => {
            const parts = String(w.id || "").split('|');
            const nisUser = parts[0] || w.id;
            const namaUser = parts[1] || "Siswa";
            const kelasUser = parts[2] || "-";
            return `
                <div class="flex justify-between items-center bg-slate-800 p-3.5 rounded-2xl border border-slate-700 mb-2.5 hover:border-blue-500/50 transition-colors gap-3">
                    <div class="min-w-0">
                        <p class="text-white font-black text-sm uppercase truncate">${gtwEscapeHtml(namaUser)}</p>
                        <p class="text-emerald-400 text-xs font-bold mt-0.5">NIS: ${gtwEscapeHtml(nisUser)} &nbsp;|&nbsp; Kelas: ${gtwEscapeHtml(kelasUser)}</p>
                    </div>
                    <button data-face-id="${gtwEscapeHtml(String(w.id || ''))}" onclick="gtwHapusWajahSatu(this)" title="Hapus Wajah Ini" class="bg-rose-500/10 text-rose-400 hover:bg-rose-500 hover:text-white p-3 rounded-xl transition-all shrink-0">
                        <i class="fa-solid fa-trash-can"></i>
                    </button>
                </div>
            `;
        }).join('');
    };

    window.gtwBukaModalDaftarWajah = function () {
        let modal = document.getElementById('gtw-modal-list-wajah');
        if (!modal) {
            const modalHtml = `
            <div id="gtw-modal-list-wajah" class="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[10060] flex items-center justify-center p-4">
                <div class="bg-slate-900 border border-slate-700 rounded-[2rem] p-5 sm:p-6 w-full max-w-md shadow-2xl relative max-h-[85vh] flex flex-col text-white">
                    <button onclick="document.getElementById('gtw-modal-list-wajah').style.display='none'" class="absolute top-5 right-5 text-slate-500 hover:text-rose-500 transition-colors"><i class="fa-solid fa-xmark text-xl"></i></button>
                    <h3 class="text-xl font-black text-white mb-1"><i class="fa-solid fa-users-viewfinder text-blue-400 mr-2"></i>Kelola Wajah Terdaftar</h3>
                    <p class="text-xs text-slate-400 mb-4">Pilih kelas untuk menyaring dan menghapus pendaftaran wajah siswa.</p>

                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2.5 pb-3 border-b border-slate-800">
                        <select id="gtw-filter-kelas-wajah" onchange="gtwFilterKelasWajah = this.value; gtwRenderListWajahModal()" class="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-xs font-bold text-blue-300 outline-none focus:border-blue-500">
                            <option value="">-- Semua Kelas --</option>
                        </select>
                        <input type="text" id="gtw-filter-cari-wajah" oninput="gtwRenderListWajahModal()" placeholder="Cari nama / NIS..." class="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white placeholder-slate-500 outline-none focus:border-blue-500">
                    </div>

                    <p id="gtw-filter-jumlah-wajah" class="text-[11px] font-bold text-slate-400 mb-2.5"></p>
                    <div id="gtw-modal-list-content" class="overflow-y-auto pr-1 flex-1"></div>
                </div>
            </div>`;
            document.body.insertAdjacentHTML('beforeend', modalHtml);
            modal = document.getElementById('gtw-modal-list-wajah');
        } else {
            modal.style.display = 'flex';
        }

        // Gabungkan daftar kelas dari Data Kelas Smart Teacher & dari data wajah yang sudah terdaftar
        const kelasSet = new Set();
        if (typeof AppState !== 'undefined' && AppState.db && Array.isArray(AppState.db.kelas)) {
            AppState.db.kelas.forEach(k => {
                if (k && k.kode) kelasSet.add(String(k.kode).trim());
            });
        }
        if (Array.isArray(gtwGlobalDataWajah)) {
            gtwGlobalDataWajah.forEach(w => {
                const kls = (String(w.id || '').split('|')[2] || '').trim();
                if (kls && kls !== '-') kelasSet.add(kls);
            });
        }

        const daftarKelasUrut = Array.from(kelasSet).sort((a, b) =>
            a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' })
        );

        const selectKelas = document.getElementById('gtw-filter-kelas-wajah');
        if (selectKelas) {
            selectKelas.innerHTML = `<option value="">-- Semua Kelas --</option>` +
                daftarKelasUrut.map(k => `<option value="${gtwEscapeHtml(k)}">Kelas ${gtwEscapeHtml(k)}</option>`).join('');
            selectKelas.value = daftarKelasUrut.includes(gtwFilterKelasWajah) ? gtwFilterKelasWajah : '';
            gtwFilterKelasWajah = selectKelas.value;
        }

        gtwRenderListWajahModal();
    };

    window.gtwHapusWajahSatu = async function (btnElement) {
        const idHapus = btnElement.getAttribute('data-face-id');
        if (!idHapus) return;
        const ws = gtwGetWorkspace();

        if (confirm("Yakin ingin menghapus wajah ini dari sistem? Siswa harus daftar ulang wajahnya.")) {
            btnElement.disabled = true;
            btnElement.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i>`;
            try {
                await fetch(`${URL_GATEWAY_PUSAT}?action=deleteFaceSingle&id=${encodeURIComponent(idHapus)}&npsn=${encodeURIComponent(ws.npsn)}`, {
                    method: 'GET',
                    mode: 'no-cors'
                });

                // Perbarui daftar di layar & memori AI seketika tanpa menutup modal atau mereset pilihan kelas
                gtwGlobalDataWajah = gtwGlobalDataWajah.filter(w => String(w.id) !== String(idHapus));
                gtwPerbaruiMatcherLokal();
                gtwRenderListWajahModal();

                alert("Berhasil dihapus dari server pusat!");
                setTimeout(() => { gtwMuatDaftarWajah(); }, 1200);
            } catch (e) {
                alert("Gagal menghapus. Periksa internet.");
                btnElement.disabled = false;
                btnElement.innerHTML = `<i class="fa-solid fa-trash-can"></i>`;
            }
        }
    };
    // ==========================================
    // MATIKAN KAMERA HARDWARE & RESET WADAH VIDEO (URUTAN AMAN)
    // ==========================================
    async function gtwMatikanKameraTotal() {
        if (gtwFaceInterval) {
            clearInterval(gtwFaceInterval);
            gtwFaceInterval = null;
        }
        if (gtwVideoCheckInterval) {
            clearInterval(gtwVideoCheckInterval);
            gtwVideoCheckInterval = null;
        }
        if (gtwHtml5QrCodeInstance) {
            const instanceLama = gtwHtml5QrCodeInstance;
            gtwHtml5QrCodeInstance = null;
            try { await instanceLama.stop(); } catch (e) {}
            try { instanceLama.clear(); } catch (e) {}
        }
        document.querySelectorAll('#gtw-videoFeed video').forEach(v => {
            try {
                if (v.srcObject && typeof v.srcObject.getTracks === 'function') {
                    v.srcObject.getTracks().forEach(track => track.stop());
                }
                v.srcObject = null;
            } catch (e) {}
        });
        await new Promise(r => setTimeout(r, 200));

        const feed = document.getElementById('gtw-videoFeed');
        if (feed && feed.parentNode) {
            const feedBaru = feed.cloneNode(false);
            feedBaru.classList.remove('gtw-ready');
            feed.parentNode.replaceChild(feedBaru, feed);
        }
    }

    // ==========================================
    // MESIN AI & QR UTAMA
    // ==========================================
    window.gtwMulaiSistem = async function () {
        gtwPancingSuaraSenyap();

        const btnStart = document.getElementById('gtw-btn-start');
        const aiStatus = document.getElementById('gtw-ai-status');
        const cameraLoading = document.getElementById('gtw-camera-loading');
        const scanLine = document.getElementById('gtw-scan-line-anim');
        const errorText = document.getElementById('gtw-error-text');

        const modulSudahSiap =
            typeof Html5Qrcode !== 'undefined' &&
            typeof faceapi !== 'undefined' &&
            Boolean(faceapi.nets.tinyFaceDetector.params);

        if (btnStart) {
            btnStart.innerHTML = modulSudahSiap
                ? `<i class="fa-solid fa-camera-rotate fa-spin mr-2"></i> Menyiapkan Kamera...`
                : `<i class="fa-solid fa-spinner fa-spin mr-2"></i> Menginisiasi AI...`;
            btnStart.disabled = true;
        }

        try {
            if (!modulSudahSiap) {
                if (aiStatus) aiStatus.innerHTML = `<span class="text-amber-400"><i class="fa-solid fa-spinner fa-spin"></i> Memuat Modul AI...</span>`;
                await Promise.all([
                    gtwMuatLibrary('https://unpkg.com/html5-qrcode', () => typeof Html5Qrcode !== 'undefined'),
                    gtwMuatLibrary('https://cdn.jsdelivr.net/npm/@vladmandic/face-api/dist/face-api.min.js', () => typeof faceapi !== 'undefined')
                ]);

                if (aiStatus) aiStatus.innerHTML = `<span class="text-amber-400"><i class="fa-solid fa-spinner fa-spin"></i> Memuat Model Wajah...</span>`;
                const MODEL_URL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model/';
                await Promise.all([
                    faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
                    faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
                    faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL)
                ]);
            }

            if (aiStatus) aiStatus.innerHTML = `<span class="text-amber-400"><i class="fa-solid fa-spinner fa-spin"></i> Menyalakan Kamera...</span>`;
            await gtwMuatDaftarWajah();

            gtwHtml5QrCodeInstance = new Html5Qrcode("gtw-videoFeed");
            await gtwHtml5QrCodeInstance.start(
                { facingMode: gtwActiveFacingMode },
                { fps: 10, qrbox: { width: 250, height: 250 } },
                (decodedText) => {
                    if (!gtwLastScanned || gtwLastScanned !== decodedText) {
                        gtwLastScanned = decodedText;

                        if (gtwCurrentMode === 'daftar') {
                            const inputEnroll = document.getElementById('gtw-input-enroll-id');
                            if (inputEnroll) {
                                inputEnroll.value = decodedText;
                                const btnRekam = document.getElementById('gtw-btn-rekam');
                                btnRekam.disabled = false;
                                btnRekam.className = "w-full lg:w-auto bg-blue-600 hover:bg-blue-500 text-white font-bold py-2.5 px-6 rounded-xl text-xs tracking-wider uppercase transition-transform hover:scale-105 active:scale-95 shadow-lg shadow-blue-500/30 cursor-pointer whitespace-nowrap shrink-0";
                                btnRekam.innerText = "REKAM WAJAH";
                                try { new Audio('https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3').play(); } catch (e) {}
                            }
                        } else {
                            const nowLocal = new Date();
                            const hariIni = nowLocal.getFullYear() + '-' + String(nowLocal.getMonth() + 1).padStart(2, '0') + '-' + String(nowLocal.getDate()).padStart(2, '0');
                            let logHarian = JSON.parse(localStorage.getItem('gateway_absen_' + hariIni) || '[]');
                            const nis = decodedText.split('|')[0];

                            if (logHarian.includes(nis)) {
                                gtwTolakAbsenGanda(decodedText);
                            } else {
                                logHarian.push(nis);
                                localStorage.setItem('gateway_absen_' + hariIni, JSON.stringify(logHarian));
                                gtwTambahLogKehadiran(decodedText, "QR");
                            }
                        }
                        setTimeout(() => { gtwLastScanned = null; }, 3000);
                    }
                },
                () => {}
            );

            const videoFeedEl = document.getElementById('gtw-videoFeed');
            const videoEl = document.querySelector('#gtw-videoFeed video');
            if (videoEl) {
                let videoSudahSiap = false;
                let aiSudahDeteksiPertama = false;

                const onVideoSiap = () => {
                    if (videoSudahSiap) return;
                    if (videoEl.paused || videoEl.readyState < 3 || !videoEl.videoWidth || !videoEl.videoHeight || videoEl.currentTime <= 0.05) {
                        return;
                    }
                    videoSudahSiap = true;

                    if (gtwVideoCheckInterval) {
                        clearInterval(gtwVideoCheckInterval);
                        gtwVideoCheckInterval = null;
                    }

                    if (videoFeedEl) videoFeedEl.classList.add('gtw-ready');
                    if (cameraLoading) cameraLoading.style.display = 'none';
                    if (scanLine) scanLine.classList.remove('hidden');
                    const flipBtn = document.getElementById('gtw-btn-flip-cam');
                    if (flipBtn) flipBtn.classList.remove('hidden');

                    if (aiStatus) {
                        aiStatus.innerHTML = `<span class="text-amber-400"><i class="fa-solid fa-spinner fa-spin"></i> Mengaktifkan AI Wajah...</span>`;
                    }

                    document.querySelectorAll('#gtw-videoFeed canvas').forEach(c => c.remove());
                    const canvas = faceapi.createCanvasFromMedia(videoEl);
                    document.getElementById('gtw-videoFeed').append(canvas);
                    const displaySize = { width: videoEl.videoWidth, height: videoEl.videoHeight };
                    faceapi.matchDimensions(canvas, displaySize);

                   let kandidatLabel = "";
                    let hitunganBeruntun = 0;
                    let wajahTerkonfirmasiTerakhir = "";

                    if (gtwFaceInterval) clearInterval(gtwFaceInterval);
                    gtwFaceInterval = setInterval(async () => {
                        if (!document.getElementById('smart-gateway-overlay')) {
                            clearInterval(gtwFaceInterval);
                            return;
                        }
                        if (videoEl.paused || videoEl.readyState < 2) return;

                        const detections = await faceapi.detectAllFaces(
                            videoEl,
                            new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.6 })
                        )
                            .withFaceLandmarks()
                            .withFaceDescriptors();

                        if (!aiSudahDeteksiPertama) {
                            aiSudahDeteksiPertama = true;
                            const statusEl = document.getElementById('gtw-ai-status');
                            if (statusEl) {
                                statusEl.innerHTML = `<span class="text-emerald-400"><i class="fa-solid fa-brain"></i> AI Aktif & Siap</span>`;
                            }
                        }

                        const resizedDetections = faceapi.resizeResults(detections, displaySize);
                        canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
                        faceapi.draw.drawDetections(canvas, resizedDetections);

                        if (detections.length > 0) {
                            const detUtama = detections[0];
                            const sidikWajah = detUtama.descriptor;
                            const lebarWajah = detUtama.detection.box.width;

                            if (gtwIsEnrolling && gtwCurrentMode === 'daftar') {
                                gtwKirimSidikWajahKePusat(gtwEnrollTargetId, sidikWajah);
                                gtwIsEnrolling = false;

                                const inputEnroll = document.getElementById('gtw-input-enroll-id');
                                inputEnroll.value = "";
                                const btnRekam = document.getElementById('gtw-btn-rekam');
                                btnRekam.disabled = true;
                                btnRekam.className = "w-full lg:w-auto px-5 py-2.5 rounded-xl font-bold text-xs tracking-wider uppercase bg-slate-700 text-slate-400 cursor-not-allowed transition whitespace-nowrap shrink-0";
                                btnRekam.innerText = "REKAM WAJAH";
                                return;
                            }

                            // Abaikan frame jika wajah masih jauh (< 85px) atau belum menghadap lurus ke tablet
                            if (gtwCurrentMode === 'absen' && (lebarWajah < 85 || !gtwCekWajahHadapLurus(detUtama.landmarks))) {
                                kandidatLabel = "";
                                hitunganBeruntun = 0;
                                return;
                            }

                            if (gtwCurrentMode === 'absen' && gtwFaceMatcher && !gtwFaceScanned) {
                                const bestMatch = gtwCariKandidatAkurat(sidikWajah);

                                if (bestMatch) {
                                    const labelMentah = bestMatch.label;
                                    if (labelMentah === wajahTerkonfirmasiTerakhir) return;

                                    if (labelMentah === kandidatLabel) {
                                        hitunganBeruntun++;
                                    } else {
                                        kandidatLabel = labelMentah;
                                        hitunganBeruntun = 1;
                                    }

                                    if (hitunganBeruntun >= 3) {
                                        gtwFaceScanned = true;
                                        wajahTerkonfirmasiTerakhir = labelMentah;
                                        kandidatLabel = "";
                                        hitunganBeruntun = 0;

                                        const nisSiswa = labelMentah.split('|')[0];
                                        const nowLocal = new Date();
                                        const hariIni = nowLocal.getFullYear() + '-' + String(nowLocal.getMonth() + 1).padStart(2, '0') + '-' + String(nowLocal.getDate()).padStart(2, '0');
                                        let logHarian = JSON.parse(localStorage.getItem('gateway_absen_' + hariIni) || '[]');

                                        if (logHarian.includes(nisSiswa)) {
                                            gtwTolakAbsenGanda(labelMentah);
                                        } else {
                                            logHarian.push(nisSiswa);
                                            localStorage.setItem('gateway_absen_' + hariIni, JSON.stringify(logHarian));
                                            gtwTambahLogKehadiran(labelMentah, "DAFTAR WAJAH");
                                        }

                                        setTimeout(() => { gtwFaceScanned = false; }, 4000);
                                    }
                                } else {
                                    kandidatLabel = "";
                                    hitunganBeruntun = 0;
                                    setTimeout(() => { wajahTerkonfirmasiTerakhir = ""; }, 5000);
                                }
                            }
                        } else {
                            kandidatLabel = "";
                            hitunganBeruntun = 0;
                            setTimeout(() => { wajahTerkonfirmasiTerakhir = ""; }, 2000);
                        }
                    }, 150);
                ['playing', 'loadeddata', 'canplay', 'timeupdate'].forEach(ev => {
                    videoEl.addEventListener(ev, onVideoSiap);
                });
                onVideoSiap();
                if (!videoSudahSiap) {
                    if (gtwVideoCheckInterval) clearInterval(gtwVideoCheckInterval);
                    gtwVideoCheckInterval = setInterval(onVideoSiap, 100);
                }
            }
        } catch (err) {
            if (aiStatus) {
                aiStatus.innerHTML = `<span class="text-rose-400"><i class="fa-solid fa-triangle-exclamation"></i> Kamera Gagal</span>`;
            }
            if (btnStart) {
                btnStart.innerHTML = `<i class="fa-solid fa-triangle-exclamation mr-2"></i> COBA LAGI`;
                btnStart.disabled = false;
                btnStart.classList.replace('bg-emerald-500', 'bg-rose-500');
            }
            if (errorText) {
                errorText.innerHTML = `<span class="text-rose-400 font-bold block mt-2 text-lg">ERROR: ${gtwEscapeHtml(err.name || err.message || err)}</span>`;
            }
        }
    };

    window.gtwGantiKamera = async function () {
        if (gtwIsSwitchingCam || !document.getElementById('smart-gateway-overlay')) return;
        gtwIsSwitchingCam = true;

        const videoFeedEl = document.getElementById('gtw-videoFeed');
        const cameraLoading = document.getElementById('gtw-camera-loading');
        const btnStart = document.getElementById('gtw-btn-start');
        const scanLine = document.getElementById('gtw-scan-line-anim');
        const aiStatus = document.getElementById('gtw-ai-status');

        try {
            if (videoFeedEl) videoFeedEl.classList.remove('gtw-ready');
            if (scanLine) scanLine.classList.add('hidden');
            if (aiStatus) aiStatus.innerHTML = `<span class="text-amber-400"><i class="fa-solid fa-spinner fa-spin"></i> Memutar Kamera...</span>`;

            if (cameraLoading && btnStart) {
                btnStart.innerHTML = `<i class="fa-solid fa-camera-rotate fa-spin mr-2"></i> Memutar Kamera...`;
                btnStart.disabled = true;
                cameraLoading.style.display = 'flex';
            }

            await gtwMatikanKameraTotal();
            gtwActiveFacingMode = (gtwActiveFacingMode === "user") ? "environment" : "user";
            await window.gtwMulaiSistem();
        } catch (e) {
            console.warn("Info ganti kamera:", e);
        } finally {
            gtwIsSwitchingCam = false;
        }
    };

    // ==========================================
    // BUKA & TUTUP OTOMATIS VIA GESTUR / TOMBOL KEMBALI
    // ==========================================
    window.bukaSmartGateway = function () {
        const ws = gtwGetWorkspace();
        if (!ws.npsn) {
            if (typeof showAlert === 'function') {
                showAlert("Ruang Kerja Kosong", "Pilih atau isi NPSN Ruang Kerja terlebih dahulu sebelum membuka Smart Gateway.", "warning");
            } else {
                alert("Pilih Ruang Kerja yang memiliki NPSN terlebih dahulu.");
            }
            return;
        }

        gtwInjectStyle();
        gtwScanCount = 0;
        gtwCurrentMode = 'absen';

        const lama = document.getElementById('smart-gateway-overlay');
        if (lama) lama.remove();

        if (window.location.hash !== '#smart-gateway') {
            history.pushState({ smartGatewayOpen: true }, '', '#smart-gateway');
        }

        const namaRuang = gtwEscapeHtml(ws.nama.replace(/_/g, ' '));
        const htmlGateway = `
        <div id="smart-gateway-overlay" class="fixed inset-0 z-[9999] bg-slate-900 text-white min-h-screen flex flex-col overflow-y-auto lg:overflow-hidden">
            <header class="bg-slate-800/80 backdrop-blur-md border-b border-slate-700 py-3 px-4 lg:py-4 lg:px-8 flex flex-col lg:flex-row lg:justify-between lg:items-center gap-3 z-10 shadow-lg">
                <div class="flex items-center justify-between gap-3 w-full lg:w-auto">
                    <div class="flex items-center gap-3 lg:gap-4 min-w-0">
                        <div class="bg-emerald-500 w-10 h-10 lg:w-12 lg:h-12 rounded-xl flex items-center justify-center shadow-lg shadow-emerald-500/30 shrink-0">
                            <i class="fa-solid fa-graduation-cap text-xl lg:text-2xl text-white"></i>
                        </div>
                        <div class="min-w-0">
                            <h1 class="text-base lg:text-2xl font-extrabold tracking-tight text-white flex flex-wrap items-center gap-1.5 leading-tight">
                                GATEWAY <span class="inline-block text-emerald-400 text-[10px] lg:text-sm font-bold border border-emerald-500/40 bg-emerald-950/60 px-2 py-0.5 rounded-md truncate max-w-[180px] lg:max-w-none">${namaRuang}</span>
                            </h1>
                            <p id="gtw-teks-mode-judul" class="text-emerald-400 font-semibold text-[10px] lg:text-sm tracking-wider uppercase truncate mt-0.5">UNIVERSAL STATION (MODE ABSENSI)</p>
                        </div>
                    </div>
                </div>

                <div class="flex bg-slate-900 p-1 rounded-xl border border-slate-700/50 shadow-inner w-full lg:w-auto">
                    <button onclick="gtwSwitchMode('absen')" id="gtw-btn-mode-absen" class="gtw-mode-btn gtw-mode-active px-5 py-2 rounded-lg font-bold text-sm flex items-center gap-2">
                        <i class="fa-solid fa-check-to-slot"></i> Absen Harian
                    </button>
                    <button onclick="gtwSwitchMode('daftar')" id="gtw-btn-mode-daftar" class="gtw-mode-btn gtw-mode-inactive px-5 py-2 rounded-lg font-bold text-sm flex items-center gap-2">
                        <i class="fa-solid fa-user-plus"></i> Daftar Wajah
                    </button>
                </div>

                <div class="hidden lg:flex items-center gap-4">
                    <div class="text-right">
                        <p class="text-slate-400 text-[10px] font-bold uppercase tracking-wider">STATUS AI</p>
                        <p id="gtw-ai-status" class="text-amber-400 font-bold text-sm flex items-center justify-end gap-2">
                            <i class="fa-solid fa-brain"></i> Menunggu Modul...
                        </p>
                    </div>
                </div>
            </header>

            <main class="flex-1 flex flex-col lg:flex-row p-3 lg:p-6 gap-4 lg:gap-6 h-full">
                <section class="flex-[3] flex flex-col gap-4">
                    <div class="bg-slate-800 rounded-2xl border border-slate-700 p-4 flex-1 flex flex-col relative shadow-2xl">
                        <div class="flex justify-between items-center mb-4">
                            <h2 class="font-bold text-slate-200 text-xs sm:text-base leading-snug pr-2 min-w-0" id="gtw-teks-kamera-judul">
                                <i class="fa-solid fa-camera text-emerald-400 mr-1.5"></i><span class="sm:hidden">Pemindai Wajah</span><span class="hidden sm:inline">Pemindai Wajah Harian</span>
                            </h2>
                            <button id="gtw-btn-info-wajah" onclick="gtwBukaModalDaftarWajah()" class="hidden bg-blue-500/20 hover:bg-blue-500/40 border border-blue-500/30 text-blue-400 text-[10px] sm:text-xs font-bold py-1 px-2.5 sm:py-2 sm:px-4 rounded-full items-center gap-1 sm:gap-2 whitespace-nowrap shrink-0 shadow-sm transition-all cursor-pointer hover:scale-105">
                                <span id="gtw-info-wajah-terdaftar" class="whitespace-nowrap">0 Wajah Terdaftar</span>
                            </button>
                        </div>

                        <div class="relative w-full aspect-[4/3] lg:aspect-video max-h-[55vh] lg:max-h-[50vh] bg-black rounded-xl overflow-hidden flex items-center justify-center border-2 border-slate-700 shrink-0">
                            <div id="gtw-videoFeed" class="absolute top-0 left-0 w-full h-full overflow-hidden"></div>
                            <div class="gtw-scan-line hidden" id="gtw-scan-line-anim"></div>
                            <button id="gtw-btn-flip-cam" onclick="gtwGantiKamera()" title="Ganti Kamera Depan/Belakang" class="hidden absolute top-3 right-3 z-30 bg-slate-900/70 hover:bg-slate-800 text-white border border-slate-600/80 w-10 h-10 rounded-full flex items-center justify-center shadow-lg backdrop-blur-sm active:scale-90 transition-all">
                                <i class="fa-solid fa-camera-rotate text-base"></i>
                            </button>
                            <div id="gtw-camera-loading" class="absolute z-30 flex flex-col items-center justify-center w-full h-full bg-slate-900/90">
                                <button onclick="gtwMulaiSistem()" id="gtw-btn-start" class="bg-emerald-500 text-white px-8 py-4 rounded-xl font-extrabold shadow-lg shadow-emerald-500/30 mb-4 hover:scale-105 active:scale-95 transition-transform">
                                    <i class="fa-solid fa-power-off mr-2"></i> NYALAKAN SISTEM
                                </button>
                                <p id="gtw-error-text" class="font-semibold text-sm text-center px-4 text-slate-400">Pastikan Anda sudah mengizinkan akses kamera di browser.</p>
                            </div>
                        </div>

                        <div id="gtw-panel-pendaftaran" class="hidden mt-4 bg-slate-900 p-3 lg:p-4 border border-blue-500/30 rounded-xl flex-col sm:flex-row gap-3 items-stretch sm:items-center shadow-inner">
                            <div class="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center w-full">
                                <div class="flex items-center gap-2.5 flex-1">
                                    <div class="w-10 h-10 rounded-lg bg-blue-500/20 border border-blue-500/40 text-blue-300 flex items-center justify-center shrink-0">
                                        <i class="fa-solid fa-qrcode text-base"></i>
                                    </div>
                                    <input type="text" id="gtw-input-enroll-id" readonly placeholder="Scan QR Siswa Baru..." class="w-full bg-slate-800 border border-slate-700 rounded-lg px-4 py-2.5 text-sm text-amber-400 font-bold focus:outline-none cursor-not-allowed">
                                </div>
                                <button onclick="gtwMulaiDaftarWajah()" id="gtw-btn-rekam" disabled class="w-full lg:w-auto px-5 py-2.5 rounded-xl font-bold text-xs tracking-wider uppercase bg-slate-700 text-slate-400 cursor-not-allowed transition whitespace-nowrap shrink-0">
                                    REKAM WAJAH
                                </button>
                            </div>
                        </div>

                        <div id="gtw-pesan-mode-absen" class="mt-4 bg-emerald-900/20 p-4 border border-emerald-500/30 rounded-xl flex gap-3 items-center shadow-inner">
                            <i class="fa-solid fa-circle-info text-emerald-500"></i>
                            <p class="text-sm text-emerald-400 font-semibold">Mode Absensi Aktif. Wajah akan otomatis direkam sebagai kehadiran. Jika AI gagal, gunakan QR Code.</p>
                        </div>
                    </div>
                </section>

                <section class="flex-[2] flex flex-col gap-4">
                    <div class="bg-slate-800 rounded-2xl border border-slate-700 p-5 flex-1 flex flex-col shadow-2xl">
                        <div class="flex justify-between items-center mb-6 pb-4 border-b border-slate-700">
                            <h2 class="font-bold text-slate-200 text-lg"><i class="fa-solid fa-list-check text-emerald-400 mr-2"></i> Log Kehadiran</h2>
                            <span class="bg-slate-700 text-slate-300 text-xs font-bold py-1 px-3 rounded-full" id="gtw-total-scan">0 Terpindai</span>
                        </div>
                        <div id="gtw-log-container" class="flex-1 overflow-y-auto space-y-3 pr-2 max-h-[45vh] lg:max-h-none"></div>
                    </div>
                </section>
            </main>
        </div>`;

        document.body.insertAdjacentHTML('beforeend', htmlGateway);

        const overlayBaru = document.getElementById('smart-gateway-overlay');
        if (overlayBaru) {
            new MutationObserver(() => {
                if (overlayBaru.classList.contains('hidden')) {
                    window.tutupSmartGateway(true);
                }
            }).observe(overlayBaru, { attributes: true, attributeFilter: ['class'] });
        }

        if (gtwAntreanKirimCloud.length > 0) gtwProsesAntreanCloud();
    };

    window.tutupSmartGateway = async function (dariNavigasi = false) {
        await gtwMatikanKameraTotal();

        const overlay = document.getElementById('smart-gateway-overlay');
        if (overlay) overlay.remove();
        const modal = document.getElementById('gtw-modal-list-wajah');
        if (modal) modal.remove();

        if (!dariNavigasi && window.location.hash === '#smart-gateway') {
            history.back();
        }

        const selectKelasAbsen = document.getElementById('abs-kelas');
        if (selectKelasAbsen && selectKelasAbsen.value && typeof loadAbsensi === 'function') {
            loadAbsensi();
        }
    };

    function gtwHandleBackNavigation() {
        if (document.getElementById('smart-gateway-overlay') && window.location.hash !== '#smart-gateway') {
            window.tutupSmartGateway(true);
        }
    }
    window.addEventListener('popstate', gtwHandleBackNavigation);
    window.addEventListener('hashchange', gtwHandleBackNavigation);

    // ==========================================
    // ARAHKAN TOMBOL "BUKA GATEWAY" DI DASHBOARD KE LAYAR TERPADU
    // ==========================================
    function gtwHubungkanTombolDashboard() {
        const mainContent = document.getElementById('main-content');
        if (!mainContent) return;

        const tombolDashboard = Array.from(mainContent.querySelectorAll('button, a')).filter(btn =>
            !btn.dataset.gtwIntegrated &&
            (/buka gateway/i.test(btn.textContent || '') ||
             /Gateway-Station|gtw\.html/i.test(btn.getAttribute('onclick') || btn.getAttribute('href') || ''))
        );

        tombolDashboard.forEach(el => {
            el.dataset.gtwIntegrated = '1';
            el.removeAttribute('href');
            el.removeAttribute('target');
            el.removeAttribute('onclick');

            const ikonLuar = el.querySelector('.fa-up-right-from-square, .fa-arrow-up-right-from-square, .fa-external-link, .fa-external-link-alt');
            if (ikonLuar) {
                ikonLuar.className = 'fa-solid fa-door-open ml-1.5';
            }

            el.addEventListener('click', function (e) {
                e.preventDefault();
                e.stopPropagation();
                window.bukaSmartGateway();
            });
        });
    }

    document.addEventListener('click', function (e) {
        const targetBtn = e.target.closest('#main-content button, #main-content a');
        if (!targetBtn) return;
        const teks = (targetBtn.textContent || '').trim();
        const aksi = (targetBtn.getAttribute('onclick') || '') + ' ' + (targetBtn.getAttribute('href') || '');
        if (/^buka gateway$/i.test(teks) || /Gateway-Station|gtw\.html/i.test(aksi)) {
            e.preventDefault();
            e.stopPropagation();
            window.bukaSmartGateway();
        }
    }, true);

    document.addEventListener('DOMContentLoaded', () => {
        gtwHubungkanTombolDashboard();
        const mainContent = document.getElementById('main-content');
        if (mainContent) {
            new MutationObserver(gtwHubungkanTombolDashboard).observe(mainContent, { childList: true, subtree: true });
        }
    });
})();
