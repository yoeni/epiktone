Epiktone - guitar processor for Windows (Standalone + VST3)
============================================================
Turkce aciklama asagida.

Requirements
- Windows 10/11, 64 bit
- Microsoft Edge WebView2 Runtime (already present on most systems).
  Otherwise: https://go.microsoft.com/fwlink/p/?LinkId=2124703

Standalone
- To update, delete the old Epiktone folder first.
- Keep Epiktone.exe next to the ui\ and analyzer\ folders.
  The interface does not open without the ui\ folder.

VST3
- To update, close your DAW and delete the old Epiktone.vst3 folder first.
  Your presets are in another folder and are not deleted.
- Copy the WHOLE Epiktone.vst3 folder to:
  C:\Program Files\Common Files\VST3\
  Then rescan plugins in your DAW.

Tone from a song (optional)
- To separate the guitar from a song, the app offers to install the tone
  analyzer on first use: about 230 MB to download, 1 GB on disk, a few
  minutes. Internet is needed only for the install. You do not need Python.
- Audio never leaves your computer. Guitar-only recordings need no install.

Tone from a reference: what to expect
- The result is a close starting tone, not an exact copy. Your guitar, pickups
  and playing are part of the sound; make the last adjustments by ear.
- If it is too distorted, lower the gain or choose a cleaner channel.
- Quiet delay and reverb are often missed; turn them on by hand if needed.
- To get closer, play the same riff and use the "Record the riff" step.

Unsigned version
- Windows SmartScreen may warn you: "More info" -> "Run anyway".

User data
- Presets: %APPDATA%\Epiktone\Presets
- Optional tone analyzer: %LOCALAPPDATA%\Epiktone\analyzer-runtime
  (also analyzer-runtime.new, analyzer-runtime.old or analyzer-venv, if present)
- Temporary files: %TEMP%\Epiktone
- If you used the installer: uninstalling keeps your presets, asks whether to
  delete the analyzer and deletes the temporary files. A silent uninstall
  keeps the analyzer.
- If you used the zip: close Epiktone and your DAW, delete the program folders,
  then delete the folders above that you do not want to keep.

License
- Epiktone is free software: GNU AGPLv3 or later (LICENSE.txt).
  It comes with no warranty. Copyright (C) 2026 Sezer Yildirim
- Source code: https://github.com/yoeni/epiktone
- AGPLv3 text and third-party licenses: ui\licenses\AGPL-3.0.txt and
  THIRD-PARTY.txt
  (for VST3: Epiktone.vst3\Contents\x86_64-win\ui\licenses)
- ASIO and VST are trademarks of Steinberg Media Technologies GmbH.


Epiktone - Windows gitar islemcisi (Standalone + VST3)
=======================================================

Gereksinimler
- Windows 10/11, 64 bit
- Microsoft Edge WebView2 Runtime (cogu sistemde yuklu).
  Yoksa: https://go.microsoft.com/fwlink/p/?LinkId=2124703

Standalone
- Guncellerken once eski Epiktone klasorunu silin.
- Epiktone.exe'yi ui\ ve analyzer\ klasorleriyle ayni yerde tutun.
  ui\ klasoru olmadan arayuz acilmaz.

VST3
- Guncellerken once DAW'i kapatin ve eski Epiktone.vst3 klasorunu silin.
  Presetleriniz baska klasordedir, silinmez.
- Epiktone.vst3 klasorunun TAMAMINI su konuma kopyalayin:
  C:\Program Files\Common Files\VST3\
  Ardindan DAW'da eklenti taramasini yenileyin.

Sarkidan ton (istege bagli)
- Bir sarkidan gitari ayirmak icin uygulama ilk kullanimda ton analizorunu
  kurmayi onerir: yaklasik 230 MB indirme, 1 GB disk alani, birkac dakika.
  Internet yalniz kurulumda gerekir. Python yuklemeniz gerekmez.
- Ses bilgisayarinizdan cikmaz. Yalniz gitar kayitlari icin kurulum gerekmez.

Referanstan ton: ne beklemeli
- Sonuc yakin bir baslangic tonudur, birebir kopya degildir. Gitariniz,
  manyetikleriniz ve calisiniz da sesin parcasidir; son rotusu kulakla yapin.
- Fazla distorsiyonluysa kazanci kisin veya daha temiz bir kanal secin.
- Hafif delay ve reverb cogu zaman algilanmaz; gerekirse elle acin.
- Daha da yaklasmak icin ayni riff'i calip "Riff'i kaydet" adimini kullanin.

Imzasiz surum
- Windows SmartScreen uyari verebilir: "Ek bilgi" -> "Yine de calistir".

Kullanici verileri
- Presetler: %APPDATA%\Epiktone\Presets
- Istege bagli ton analizoru: %LOCALAPPDATA%\Epiktone\analyzer-runtime
  (varsa analyzer-runtime.new, analyzer-runtime.old ve analyzer-venv de)
- Gecici dosyalar: %TEMP%\Epiktone
- Kurulum programini kullandiysaniz: kaldirma islemi presetleri korur,
  analizorun silinip silinmeyecegini sorar ve gecici dosyalari siler. Sessiz
  kaldirma analizoru korur.
- Zip kullandiysaniz: Epiktone'u ve DAW'i kapatin, program klasorlerini silin,
  sonra yukaridaki klasorlerden saklamak istemediklerinizi silin.

Lisans
- Epiktone ozgur yazilimdir: GNU AGPLv3 veya sonrasi (LICENSE.txt).
  Hicbir garanti verilmez. Telif: (C) 2026 Sezer Yildirim
- Kaynak kod: https://github.com/yoeni/epiktone
- AGPLv3 metni ve ucuncu taraf lisanslari: ui\licenses\AGPL-3.0.txt ve
  THIRD-PARTY.txt
  (VST3 icin Epiktone.vst3\Contents\x86_64-win\ui\licenses)
- ASIO ve VST, Steinberg Media Technologies GmbH'nin ticari markalaridir.
