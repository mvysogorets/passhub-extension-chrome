rmdir /s /q passhub-extension
mkdir passhub-extension
copy popup.js passhub-extension
copy popup.css passhub-extension
copy popup.html passhub-extension
copy manifest.json passhub-extension
copy passhubTabScript.js passhub-extension
copy autofill.js passhub-extension
copy background.js passhub-extension
copy options.js passhub-extension
copy options.html passhub-extension

copy passkeyBridge.js passhub-extension
copy passkeyInterceptor.js passhub-extension

xcopy /i images passhub-extension\images
xcopy /i fonts  passhub-extension\fonts

for /f "usebackq delims=" %%v in (`powershell -NoProfile -Command "(Get-Content manifest.json | ConvertFrom-Json).version"`) do set VERSION=%%v

tar -acf  passhub-extension-%VERSION%.zip passhub-extension
