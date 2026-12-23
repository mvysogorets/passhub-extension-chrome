

// const windowClose = () => { consoleLog('xxx') };
// const consoleLog = console.log;


const consoleLog = () => { };
const windowClose = window.close;

let activeTab = null;

let frameResponded = 0;
let validFrames = [];
let sameUrlFrames = [];
let paymentFrames = [];
let paymentStatus = "not a payment page";
let paymentHost = null;

let addressFrames = [];

// all enrties found by passhub.net for the current tab 
let foundRecords = [];

function validFramesRemove(frame) {
  validFrames = validFrames.filter(e => e !== frame);
}

function notConnected() {
  showPage(".login-page");
  document.querySelector('#address').style.display = 'none';
  document.querySelector('#credit-card').style.display = 'none';
  document.querySelector('#password-icon').style.display = 'none';

  browser.storage.local.get("passhubHost")
    .then(data => {
      consoleLog("storage");
      consoleLog(data);
      if (!data || !data.passhubHost || (data.passhubHost == '')) {
        currentServer = { passhubHost: "passhub.net" };
      } else {
        currentServer = data;
      }
      let passhubHost = currentServer.passhubHost.toLowerCase();

      document.getElementById('server-name-element').style.display = 'none';
      document.getElementById('login-to-passhub-link').innerText = passhubHost;
      document.querySelector('#passhub-link').onclick = () => { activatePassHubTab(passhubHost) };
    })
}

function gotPaymentStatus(tab, frame, response) {

  consoleLog("gotPaymentStatus");
  consoleLog(response);

  if (response == "payment page") {
    paymentStatus = response;
    paymentFrames.push(frame);

  } else if (response == "address page") {
    paymentStatus = response;
    addressFrames.push(frame);
    consoleLog(addressFrames);

  } else if (response == "payment and address page") {
    addressFrames.push(frame);
    paymentFrames.push(frame);
    consoleLog(paymentFrames);
    paymentStatus = "payment page";   // card priority
  }

  if ((response == "not valid frame") || (response == "no inputs found")) {
    validFramesRemove(frame);
  } else {
    frameResponded++;
  }

  if (frameResponded == validFrames.length) {

    let mainURL = new URL(activeTab.url);

    const mainDomains = mainURL.host.split('.').reverse();
    if (mainDomains[mainDomains.length - 1] == 'www') {
      mainDomains.pop();
    }

    for (let frame of validFrames) {

      const frameURL = new URL(frame.url);
      const frameDomains = frameURL.host.split('.').reverse();
      if (frameDomains[frameDomains.length - 1] == 'www') {
        frameDomains.pop();
      }

      const minLength = mainDomains.length < frameDomains.length ? mainDomains.length : frameDomains.length;
      const maxLength = mainDomains.length > frameDomains.length ? mainDomains.length : frameDomains.length;
      if (maxLength - minLength > 1) {
        continue;
      }
      let same = true;
      for (let i = 0; i < minLength; i++) {
        if (frameDomains[i] != mainDomains[i]) {
          same = false;
          break;
        }
      }
      if (same) {
        sameUrlFrames.push(frame);
      }
    }

    if (paymentFrames.length) {
      const paymentUrl = new URL(paymentFrames[0].url);
      paymentHost = paymentUrl.host;
    }

    let message2backgroundId = "not a payment page";

    if (paymentHost) {
      message2backgroundId = "payment page"
    }

    if (paymentFrames.length) {
      message2backgroundId = "payment page"
    } else if (addressFrames.length) {
      message2backgroundId = "address page"
    }

    chrome.runtime.sendMessage({ id: message2backgroundId, url: tab.url, tabId: tab.id })
      .then(bgResponse => {
        const p = document.querySelector('#status-text');
        if (bgResponse.status == 'not connected') {
          notConnected();
        }
      })
      .catch(err => {
        consoleLog('catch 32');
        consoleLog(err);
      })
  }
}

function paymentPlatform() {
  if (paymentHost) {
    let mainURL = new URL(activeTab.url);
    let mHost = mainURL.host;

    let parts = mainURL.host.split('.');

    if (parts.length > 1) {
      mHost = parts.slice(parts.length - 2).join('.');
    }
    parts = paymentHost.split('.');

    let pHost = paymentHost;

    if (parts.length > 1) {
      pHost = parts.slice(parts.length - 2).join('.')
    }
    if (pHost != mHost) {
      return paymentHost;
    }
  }
  return null;
}

function notRegularPage(url) {
  // a page where injectScript fails
  // e.g. about:debugging#/runtime/this-firefox
  showPage(".not-a-regular-page");
  document.querySelector('#address').style.display = 'none';
  document.querySelector('#credit-card').style.display = 'none';
  document.querySelector('#password-icon').style.display = 'none';

  document.getElementById('not-a-regular-page-url').innerText = url;
}

const INJECTION_TIMEOUT_MS = 200;

// Rejects if the promise is not settled in time. The underlying operation
// is not cancelled, its late result is just ignored.
function withTimeout(promise, ms) {
  let timerId;
  const timeout = new Promise((_, reject) => {
    timerId = setTimeout(() => reject(new Error(`timeout after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout])
    .finally(() => clearTimeout(timerId));
}

function installScript(tab, frame) {
  chrome.tabs.sendMessage(tab.id, { id: 'payment status' }, { frameId: frame.frameId })
    .then(response => {
      // passkeyBridge.js is always present as a content script and has an onMessage
      // listener, so a missing autofill.js no longer rejects: it resolves with undefined.
      // Treat an empty response as "autofill.js is not loaded yet".
      if (response === undefined || response === null) {
        throw new Error('autofill.js not loaded');
      }
      gotPaymentStatus(tab, frame, response);
    })
    .catch(err => {  // normal track: script not  loaded yet (first time the popup opens on the active page)
      /*
      consoleLog(`catch69 frame: ${frame.frameId}`);
      consoleLog(err);
      */
      withTimeout(
        chrome.scripting.executeScript(
          {
            target: { tabId: tab.id, frameIds: [frame.frameId] },
            files: ['autofill.js'],
            injectImmediately: true,
          }),
        INJECTION_TIMEOUT_MS)
        .then(injectionResult => {
          chrome.tabs.sendMessage(tab.id, { id: 'payment status' }, { frameId: frame.frameId })
            .then(response => {
              gotPaymentStatus(tab, frame, response);
            })
            .catch(err => {
              consoleLog(`catch70 frame: ${frame.frameId} ${frame.url}`);
              consoleLog(err);
              gotPaymentStatus(tab, frame, "not valid frame");
            })
        })
        .catch(err => {
          consoleLog(`catch71 frame: ${frame.frameId} ${frame.url}`);
          consoleLog(err);
          if (frame.frameId == 0) {
            notRegularPage(activeTab.url);
          }
          gotPaymentStatus(tab, frame, "not valid frame");
        })
    })
}

const dial =
  `<svg style="transform: rotate(90deg) scale(-1,1)" width="24" viewBox="0 0 200 200" version="1.1"
    xmlns="http://www.w3.org/2000/svg">
    <circle r="90" cx="100" cy="100" fill="transparent" stroke-width="20">
    </circle>
    <circle class="otp-dial" r="85" cx="100" cy="100" fill="transparent"  stroke-width="30";
        stroke-dashoffset="0"></circle>
</svg>`

function setOtpDial(val) {
  const circles = document.querySelectorAll('svg .otp-dial');

  if (isNaN(val)) {
    val = 100;
  } else {
    if (val < 0) { val = 0; }
    if (val > 100) { val = 100; }


    for (const circle of circles) {
      const r = circle.getAttribute('r');
      const c = Math.PI * (r * 2);
      const pct = c - ((100 - val) / 100) * c;

      circle.style.strokeDashoffset = pct;
      circle.style.strokeDasharray = c;

    }
  }
}

// all entries foundRecords by passhub.net for the current tab 

function updateOtp() {
  for (let i = 0; i < foundRecords.length; i++) {
    if ('totp_next' in foundRecords[i]) {
      foundRecords[i].totp = foundRecords[i].totp_next;
      const record = document.querySelector(`[data-row = "${i}"]`)
      const totpValue = record.querySelector('.totp-value')
      if (totpValue) {
        totpValue.innerText = foundRecords[i].totp;
      }
    }
  }
}

setInterval(() => {
  const d = new Date();
  setOtpDial((d.getSeconds() % 30) * 10 / 3)
  if ((d.getSeconds() % 30) == 0) {
    updateOtp()
  }
}, 1000)

function hideTitles() {
  for (const foundEntry of document.querySelectorAll(".found-entry")) {
    foundEntry.setAttribute('data-save-title', foundEntry.title);
    foundEntry.title = '';
  }
}

function restoreTitles() {
  for (const foundEntry of document.querySelectorAll(".found-entry")) {
    foundEntry.title = foundEntry.getAttribute('data-save-title');
  }
}

document.querySelector('#modal-mask').addEventListener('click', (ev) => {
  ev.stopPropagation();
  ev.target.style.display = 'none';
  restoreTitles();

  const copyDialogs = document.querySelectorAll('.copy-dialog')
  for (const copyDialog of copyDialogs) {
    copyDialog.style.display = 'none'
  }
})

function copyDivEntryClick(ev, fieldName) {
  ev.stopPropagation();
  document.querySelector('#modal-mask').style.display = 'none';
  restoreTitles();
  const foundEntry = ev.target.closest('.found-entry');
  const row = parseInt(foundEntry.getAttribute('data-row'));


  if (paymentStatus == "payment page") {
    const card = foundRecords[row].card;
    if (fieldName == "cc-name") {
      navigator.clipboard.writeText(card[4].trim())
    }
    if (fieldName == "cc-number") {
      navigator.clipboard.writeText(card[3].trim())
    }
    if (fieldName == "cc-exp-month") {
      navigator.clipboard.writeText(card[5].trim())
    }
    if (fieldName == "cc-exp-year") {
      navigator.clipboard.writeText(card[6].trim())
    }
    if (fieldName == "cc-exp") {
      const exp = `${card[5]}/${card[6].slice(-2)}`
      navigator.clipboard.writeText(exp)
    }
    if (fieldName == "cc-csc") {
      navigator.clipboard.writeText(card[7].trim())
    }
    if (fieldName == "postal-code") {
      navigator.clipboard.writeText(card[8].trim())
    }

  } else if (paymentStatus == "address page") {
    const address = foundRecords[row].address;
    if (fieldName == "street-address1") {
      navigator.clipboard.writeText(address[3].trim())
    }
    if (fieldName == "street-address2") {
      navigator.clipboard.writeText(address[4].trim())
    }
    if (fieldName == "city") {
      navigator.clipboard.writeText(address[5].trim())
    }
    if (fieldName == "state") {
      navigator.clipboard.writeText(address[6].trim())
    }
    if (fieldName == "zip") {
      navigator.clipboard.writeText(address[7].trim())
    }
    if (fieldName == "country") {
      navigator.clipboard.writeText(address[8].trim())
    }
  } else {
    const field = foundRecords[row][fieldName];
    navigator.clipboard.writeText(field.trim())
  }

  const p = ev.target.closest('.copy-dialog');
  p.style.display = 'none'
}

function startCopiedTimer() {
  setTimeout(() => {
    document
      .querySelectorAll(".copied")
      .forEach((e) => (e.style.display = "none"));
    windowClose();

  }, 1000);
}

function renderFoundEntry(entryData, row) {

  const foundEntry = document.createElement('div');
  foundEntry.setAttribute('data-row', `${row}`);
  foundEntry.setAttribute('class', 'found-entry');

  const copyDialog = document.createElement('div');
  copyDialog.setAttribute('class', 'copy-dialog')

  if (paymentStatus == "payment page") {

    const copyCcName = document.createElement('div');
    copyCcName.innerHTML = '<span>Copy name</span>';

    copyCcName.addEventListener('click', (ev) => {
      copyDivEntryClick(ev, 'cc-name');
    })
    copyDialog.append(copyCcName);

    const copyCcNumber = document.createElement('div');
    copyCcNumber.innerHTML = '<span>Copy number</span>';

    copyCcNumber.addEventListener('click', (ev) => {
      copyDivEntryClick(ev, 'cc-number');
    })
    copyDialog.append(copyCcNumber);

    const copyCcCSC = document.createElement('div');
    copyCcCSC.innerHTML = '<span>Copy CVC</span>';

    copyCcCSC.addEventListener('click', (ev) => {
      copyDivEntryClick(ev, 'cc-csc');
    })
    copyDialog.append(copyCcCSC);

    const copyCcExp = document.createElement('div');
    const card = entryData.card;
    const copyCcExpSpan = document.createElement('span');
    copyCcExpSpan.textContent = `Copy Exp. Date ${card[5]}/${card[6].slice(-2)}`;
    copyCcExp.append(copyCcExpSpan);

    copyCcExp.addEventListener('click', (ev) => {
      copyDivEntryClick(ev, 'cc-exp');
    })
    copyDialog.append(copyCcExp);


    const copyZip = document.createElement('div');
    copyZip.innerHTML = '<span>Copy Zip / postal-code</span>';

    copyZip.addEventListener('click', (ev) => {
      copyDivEntryClick(ev, 'postal-code');
    })
    copyDialog.append(copyZip);

  } else if (paymentStatus == "address page") {

    const copyStreetAddress1 = document.createElement('div');
    copyStreetAddress1.innerHTML = '<span>Copy Street Address 1</span>';

    copyStreetAddress1.addEventListener('click', (ev) => {
      copyDivEntryClick(ev, 'street-address1');
    })
    copyDialog.append(copyStreetAddress1);

    const copyStreetAddress2 = document.createElement('div');
    copyStreetAddress2.innerHTML = '<span>Copy Street Address 2</span>';

    copyStreetAddress2.addEventListener('click', (ev) => {
      copyDivEntryClick(ev, 'street-address2');
    })
    copyDialog.append(copyStreetAddress2);

    const copyCity = document.createElement('div');
    copyCity.innerHTML = '<span>Copy City</span>';

    copyCity.addEventListener('click', (ev) => {
      copyDivEntryClick(ev, 'city');
    })
    copyDialog.append(copyCity);

    const copyState = document.createElement('div');
    copyState.innerHTML = '<span>Copy State</span>';

    copyState.addEventListener('click', (ev) => {
      copyDivEntryClick(ev, 'state');
    })
    copyDialog.append(copyState);

    const copyZip = document.createElement('div');
    copyZip.innerHTML = '<span>Copy Zip</span>';

    copyZip.addEventListener('click', (ev) => {
      copyDivEntryClick(ev, 'zip');
    })
    copyDialog.append(copyZip);

    const copyCountry = document.createElement('div');
    copyCountry.innerHTML = '<span>Copy Country</span>';

    copyCountry.addEventListener('click', (ev) => {
      copyDivEntryClick(ev, 'country');
    })
    copyDialog.append(copyCountry);

  } else {
    const copyUsername = document.createElement('div');
    copyUsername.innerHTML = '<span>Copy Username</span>';

    copyUsername.addEventListener('click', (ev) => {
      copyDivEntryClick(ev, 'username');
    })
    copyDialog.append(copyUsername);

    const copyPassword = document.createElement('div');
    copyPassword.innerHTML = '<span>Copy Password</span>';

    copyPassword.addEventListener('click', (ev) => {
      copyDivEntryClick(ev, 'password');
    })
    copyDialog.append(copyPassword);
  }

  foundEntry.setAttribute('title', 'Click to fill the form');

  if ("totp" in entryData) {
    const copyTotp = document.createElement('div');
    copyTotp.innerHTML = '<span>Copy One-time Code</span>';

    copyTotp.addEventListener('click', (ev) => {
      copyDivEntryClick(ev, 'totp');
    })
    copyDialog.append(copyTotp);
    foundEntry.setAttribute('title', 'Click to fill the form & copy TOTP');
  }

  copyDialog.style.display = 'none';
  foundEntry.append(copyDialog);

  const fillSpan = document.createElement('span')
  fillSpan.setAttribute('class', 'three-dots')

  fillSpan.innerHTML = '<img src="images/three-dots-vertical.svg">'
  fillSpan.setAttribute('title', 'Details')
  foundEntry.append(fillSpan);

  fillSpan.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const p = ev.target.closest('.found-entry');
    const c = p.querySelector('.copy-dialog');
    c.style.display = 'block';
    document.querySelector('#modal-mask').style.display = 'block'
    hideTitles()
  })

  foundEntry.onclick = advItemClick;

  const titleDiv = document.createElement('div');
  titleDiv.setAttribute('class', 'found-title');
  titleDiv.innerText = entryData.title;
  foundEntry.appendChild(titleDiv);

  const safeDiv = document.createElement('div');
  safeDiv.setAttribute('class', 'found-safe');
  safeDiv.innerText = entryData.safe;
  foundEntry.appendChild(safeDiv);

  if ("totp" in entryData) {
    const totpDiv = document.createElement('div');
    totpDiv.setAttribute('class', 'found-totp');
    totpDiv.innerHTML = dial;
    totpDiv.innerHTML += '<div style="margin: 0 20px 0 10px; font-size: 14px">One-time code (TOTP)</div>';
    const totpValue = document.createElement('div');
    totpValue.setAttribute("title", "Copy one-time code");

    const totpCode = document.createElement('code');
    totpCode.setAttribute('class', 'totp-value');
    totpCode.appendChild(document.createTextNode(entryData.totp));

    const copiedDiv = document.createElement('div');
    copiedDiv.setAttribute('class', 'copied');
    const copiedLabel = document.createElement('div');
    copiedLabel.textContent = 'Copied \u2713';
    copiedDiv.appendChild(copiedLabel);
    totpCode.appendChild(copiedDiv);

    totpValue.appendChild(totpCode);

    totpValue.addEventListener('click', (ev) => {
      ev.stopPropagation();
      totpValue.querySelector('.copied').style.display = 'initial';
      startCopiedTimer();
      navigator.clipboard.writeText(entryData.totp.trim()).then(() => {
        //windowClose();
      })
    })
    totpDiv.appendChild(totpValue);
    foundEntry.appendChild(totpDiv);
  }
  return foundEntry;
}


/*------------------------------------------------*/
document.querySelector('#password-icon').addEventListener('click', () => {

  chrome.tabs.query({ active: true, currentWindow: true })
    .then(tabs => {

      chrome.runtime.sendMessage({ id: "not a payment page", url: tabs[0].url, tabId: tabs[0].id })
        .then(bgResponse => {
          const p = document.querySelector('#status-text');
          if (bgResponse.status == 'not connected') {
            notConnected();
          }
        })
        .catch(err => {
          consoleLog('catch 32');
          consoleLog(err);
        })
    })
})

document.querySelector('#credit-card').addEventListener('click', () => {

  chrome.runtime.sendMessage({ id: "payment page" /*, url: tab.url, tabId: tab.id */ })
    .then(bgResponse => {
      const p = document.querySelector('#status-text');
      if (bgResponse.status == 'not connected') {
        notConnected();
      }
    })
    .catch(err => {
      consoleLog('catch 32');
      consoleLog(err);
    })
})


document.querySelector('#address').addEventListener('click', () => {

  chrome.runtime.sendMessage({ id: "address page" /*, url: tab.url, tabId: tab.id */ })
    .then(bgResponse => {
      const p = document.querySelector('#status-text');
      if (bgResponse.status == 'not connected') {
        notConnected();
      }
    })
    .catch(err => {
      consoleLog('catch 32');
      consoleLog(err);
    })
})

/*------------------------------------------------*/

function setServerName(passhubInstance) {

  const passhubInstanceLink = document.getElementById('server-name-element');
  if (passhubInstance != "www.passhub.net") {
    if (passhubInstance.startsWith("www.")) {
      passhubInstanceLink.innerText = passhubInstance.substring(4);
    } else {
      passhubInstanceLink.innerText = passhubInstance;
    }
    passhubInstanceLink.href = `https://${passhubInstance}`
    passhubInstanceLink.style.display = 'block';
  } else {
    passhubInstanceLink.innerText = '';
    passhubInstanceLink.style.display = 'none';
  }
}

function renderAccounts(message) {
  if ('passhubInstance' in message) {
    setServerName(message.passhubInstance);
  }

  foundRecords = message.found;

  if (message.id === "payment") {
    paymentStatus = "payment page";
    document.querySelector('#address').style.display = 'initial';
    document.querySelector('#credit-card').style.display = 'none';
    document.querySelector('#password-icon').style.display = 'initial';

    if (paymentHost) {
      let platform = paymentPlatform();
      if (platform) {
        document.getElementById('paygate').style.display = 'block';
        document.getElementById('paygate-url').innerText = platform;
      }
    }
  } else if (message.id === "address") {
    paymentStatus = "address page";
    document.querySelector('#address').style.display = 'none';
    document.querySelector('#credit-card').style.display = 'initial';
    document.querySelector('#password-icon').style.display = 'initial';

  } else {
    paymentStatus = "not a payment page";
    document.querySelector('#password-icon').style.display = 'none';
    document.querySelector('#address').style.display = 'initial';
    document.querySelector('#credit-card').style.display = 'initial';
  }

  if (foundRecords.length === 0) {
    showPage(".not-found-page");
    if (message.id === "payment") {
      document.getElementById("not-found-password").style.display = "none";
      document.getElementById("not-found-payment-card").style.display = "block";
      document.getElementById("not-found-address").style.display = "none";
    } else if (message.id === "address") {
      document.getElementById("not-found-password").style.display = "none";
      document.getElementById("not-found-payment-card").style.display = "none";
      document.getElementById("not-found-address").style.display = "block";

    } else {
      document.getElementById("not-found-password").style.display = "block";
      document.getElementById("not-found-payment-card").style.display = "none";
      document.getElementById("not-found-address").style.display = "none";
      const notFoundHostName = document.getElementById("not-found-hostname");
      notFoundHostName.innerText = message.hostname;
    }
    return;
  }

  if (message.id == "payment") {
    document.getElementById("select_record").innerText = "Select a bank card:";
  } else if (message.id == "address") {
    document.getElementById("select_record").innerText = "Select an address:";
  } else {
    document.getElementById("select_record").innerText = "Select an account:";
  }

  const adviceListDiv = document.querySelector('#advice-list');
  adviceListDiv.replaceChildren() // clean-up the div (hiding errors - there should be nothing.. :)

  try {
    for (let i = 0; i < foundRecords.length; i++) {
      const foundEntry = renderFoundEntry(foundRecords[i], i)

      adviceListDiv.appendChild(foundEntry);
    }
  } catch (e) {
    consoleLog('catch 193');
    consoleLog(e);
  }
  adviceListDiv.style.display = 'block';
  showPage(".advice-page")
}

function advItemClick(e) {
  const row = parseInt(this.getAttribute('data-row'));

  chrome.tabs.query({ active: true, currentWindow: true })
    .then(tabs => {

      if (paymentStatus == "payment page") {
        if (paymentHost) {

          for (let frame of paymentFrames) {
            chrome.tabs.sendMessage(
              tabs[0].id,
              {
                id: 'card',
                card: foundRecords[row].card,
              },
              { frameId: frame.frameId })
              .then(response => {
                windowClose();
              })
              .catch(err => {
                consoleLog('catched 169');
                consoleLog(err);
              })
          }
        }
        return;
      }

      if (paymentStatus == "address page") {
        for (let frame of addressFrames) {
          chrome.tabs.sendMessage(
            tabs[0].id,
            {
              id: 'address',
              address: foundRecords[row].address,
            },
            { frameId: frame.frameId })
            .then(response => {
              windowClose();
            })
            .catch(err => {
              consoleLog('catched 169');
              consoleLog(err);
            })
        }
        return;
      }

      for (let frame of sameUrlFrames) {

        const messageToContentScript = {
          id: 'loginRequest',
          username: foundRecords[row].username,
          password: foundRecords[row].password,
          frameId: frame.frameId //debug
        }
        if ("totp" in foundRecords[row]) {
          navigator.clipboard.writeText(foundRecords[row].totp.trim())
          messageToContentScript.totp = foundRecords[row].totp.trim()
        }

        chrome.tabs.sendMessage(
          tabs[0].id, messageToContentScript,
          { frameId: frame.frameId }
        )
          .then(response => {
            windowClose();
          })
          .catch(err => {
            consoleLog('catched 169');
            consoleLog(err);
          })
      }
    });
}

function showPage(pageSelector) {
  const pages = document.querySelectorAll('.page');
  for (const page of pages) {
    page.style.display = "none";
  }
  const thePage = document.querySelector(pageSelector);
  thePage.style.display = 'block';
}

// Populates and shows the passkey chooser page using the context the background
// script stashed in chrome.storage.session (see passkey-chooser-context handling
// in background.js), then shows it instead of the regular lookup flow.
function showPasskeyChooserPage(message) {
  // document.body.classList.add('passkey-view');
  /*
    document.querySelector('#address').style.display = 'none';
    document.querySelector('#credit-card').style.display = 'none';
    document.querySelector('#password-icon').style.display = 'none';
  */

  // setServerName();

  console.log('showPasskeyChooserPage got', message);


  const context = message.data;
  const mode = context.mode;
  const publicKey = context.options.publicKey || {};
  consoleLog('showPasskeyChooserPage publicKey', publicKey);


  let hostname = publicKey.rp?.Id || '';
  if (!hostname && context.url) {
    try {
      hostname = new URL(context.url).hostname;
    } catch (err) {
      consoleLog(err);
    }
  }
  const siteName = publicKey.rp?.name || hostname || 'this site';
  const userName = publicKey.user?.displayName || publicKey.user?.name || '';

  document.querySelector('#passkey-heading').textContent = mode === 'get' ? 'Sign in with passkey' : 'Create passkey';
  document.querySelector('#passkey-action').textContent = mode === 'get' ? 'Use a passkey for' : 'Save a passkey for';
  document.querySelector('#passkey-site').textContent = siteName;
  document.querySelector('#passkey-user').textContent = userName;
  document.querySelector('#passkey-passhub').textContent = mode === 'get' ? 'Use PassHub' : 'Save in PassHub';

  // The port's disconnect tells background the popup closed; the message says how.
  const port = chrome.runtime.connect({ name: 'passkey-chooser' });
  port.postMessage({ requestId: context.requestId });

  port.onMessage.addListener((msg) => {
    // only "not connected" may arrive
    consoleLog('port got msg');
    consoleLog(msg);

    notConnected();
    port.disconnect();
  })

  const choose = (choice) => {

    consoleLog('context');
    consoleLog(context);

    port.postMessage({ requestId: context.requestId, context, choice });
    if (choice != 'passhub') {
      windowClose();
    }
  };

  document.querySelector('#passkey-passhub').addEventListener('click', () => choose('passhub'));
  document.querySelector('#passkey-system').addEventListener('click', () => choose('system'));
  document.querySelector('#passkey-cancel').addEventListener('click', () => choose('cancel'));

  if (message.server) {
    try {
      setServerName(new URL(message.server).hostname);
    } catch (err) {
      consoleLog(err);
    }
  }

  showPage(".passkey-page");
}

// Several passkeys match the site: show origin + username of each, report the choice to background.
let passkeySelectPort = null;

// Safe / folder tree (flat list with parent indexes), same structure as the safe panel in PassHub, no icons.
// Safes start expanded, folders collapsed; the arrow toggles, a click on the name selects.
function renderSelectTree(list, nodes, onSelect) {
  const children = new Map(); // parent index -> [node]
  for (const n of nodes) {
    if (!children.has(n.parent)) children.set(n.parent, []);
    children.get(n.parent).push(n);
  }
  const expanded = new Set(nodes.filter(n => n.isSafe).map(n => n.index));

  const draw = () => {
    list.textContent = '';
    const walk = (parent, depth) => {
      for (const n of children.get(parent) || []) {
        const kids = children.get(n.index) || [];
        const row = document.createElement('div');
        row.className = 'passkey-tree-row';
        row.style.paddingLeft = (depth * 20 + 4) + 'px';

        const arrow = document.createElement('span');
        arrow.className = 'passkey-tree-arrow';
        arrow.textContent = kids.length ? (expanded.has(n.index) ? '▾' : '▸') : '';
        if (kids.length) {
          arrow.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (expanded.has(n.index)) expanded.delete(n.index); else expanded.add(n.index);
            draw();
          });
        }
        const name = document.createElement('span');
        name.className = 'passkey-tree-name' + (n.isSafe ? ' passkey-tree-safe' : '');
        name.textContent = n.name;
        row.append(arrow, name);
        row.addEventListener('click', () => onSelect(n.index));
        list.appendChild(row);

        if (kids.length && expanded.has(n.index)) walk(n.index, depth + 1);
      }
    };
    walk(-1, 0);
  };
  draw();
}

function showPasskeySelectPage(context) {

  // setServerName();
  if (passkeySelectPort) {
    passkeySelectPort.disconnect();  // newer request replaces the old one
  }
  const port = chrome.runtime.connect({ name: 'passkey-select' });
  passkeySelectPort = port;

  document.querySelector('.passkey-select-page .passkey-heading').textContent =
    context.title || 'Choose a passkey';
  const list = document.querySelector('#passkey-select-list');
  list.textContent = '';
  if (context.tree) {
    renderSelectTree(list, context.candidates || [], (index) => {
      port.postMessage({ index });
      windowClose();
    });
    document.querySelector('#passkey-select-cancel').onclick = () => windowClose();
    showPage('.passkey-select-page');
    return;
  }

  if (context.candidates.length == 0) {
    document.querySelector('.passkey-select-page .passkey-heading').textContent =
      'No suitable passkey found';
  }

  for (const c of context.candidates || []) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'passkey-secondary passkey-select-item';

    const origin = document.createElement('div');
    origin.className = 'passkey-select-origin';
    origin.textContent = c.origin ?? context.rpId ?? '';
    if (!origin.textContent) origin.style.display = 'none';
    const user = document.createElement('div');
    user.className = 'passkey-select-user';
    user.textContent = c.username || c.title || '';
    button.append(origin, user);

    button.addEventListener('click', () => {
      port.postMessage({ index: c.index });
      windowClose();
    });
    list.appendChild(button);
  }
  document.querySelector('#passkey-select-cancel').onclick = () => windowClose(); // disconnect = cancel
  showPage('.passkey-select-page');
}

// PassHub reported an error. Background holds the answer to the page until this popup
// closes, which it learns from the port's disconnect.
let passkeyErrorPort = null;

function showPasskeyErrorPage(context) {
  if (!passkeyErrorPort) {
    passkeyErrorPort = chrome.runtime.connect({ name: 'passkey-error' });
    // messages keep the background service worker, which holds the answer, alive
    setInterval(() => passkeyErrorPort.postMessage({ id: 'keep-alive' }), 20000);
  }
  document.querySelector('#passkey-error-text').textContent = context.error;
  document.querySelector('#passkey-error-close').onclick = () => window.close();
  showPage('.passkey-error-page');
}

function activatePassHubDocTab() {
  const manifest = chrome.runtime.getManifest();
  const urlList = manifest.externally_connectable.matches;

  chrome.tabs.query({ url: urlList, currentWindow: true }, tabs => {
    for (let tab of tabs) {
      if (tab.url.includes('/doc/browser-extension')) {
        chrome.tabs.update(tab.id, { active: true });
        return;
      }
    }
    window.open('https://passhub.net/doc/browser-extension', '_blank');
  });
}

function activatePassHubTab(passhubHost = "passhub.net") {
  const manifest = chrome.runtime.getManifest();
  const urlList = manifest.externally_connectable.matches;

  chrome.tabs.query({ url: urlList, currentWindow: true })
    .then(passHubTabs => {
      for (let tab of passHubTabs) {
        if (tab.url.includes('doc')) {
          continue;
        }
        let url = new URL(tab.url);
        if (url.host == passhubHost) {
          chrome.tabs.update(tab.id, { active: true });
          window.close();
          return;
        }
      }
      window.open(`https://${passhubHost}`, '_blank');
    })
    .catch(err => {
      consoleLog('catch 657');
      consoleLog(err);
    })
}

document.querySelector('.help').onclick = activatePassHubDocTab;

document.querySelector('#server-name-element').onclick = () => {
  let passhubHost = document.querySelector('#server-name-element').innerText;
  activatePassHubTab(passhubHost);
}

document.querySelector('.close-popup').addEventListener('click', (ev) => {
  window.close()
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {

  if (request.id === "passkey-select-list") {
    sendResponse({ response: 'Bye' });
    showPasskeySelectPage(request.context);
    return;
  }

  if (request.id === "passkey-error") {
    sendResponse({ response: 'Bye' });
    showPasskeyErrorPage(request.context);
    return;
  }

  if (request.id === "not connected") {
    sendResponse({ response: 'Bye' })
    notConnected();
  }

  if ((request.id === "advise") || (request.id === "payment") || (request.id === "address")) {
    sendResponse({ response: 'Bye' })
    renderAccounts(request);
    return;
  }
});

// If background.js stashed a passkey chooser context (see "passkey-chooser-context"
// in background.js), show the passkey page instead of running the regular lookup flow.
chrome.storage.session.get(['passkeyChooserContext', 'passkeySelectContext', 'passkeyErrorContext'])
  .then(({ passkeyChooserContext, passkeySelectContext, passkeyErrorContext }) => {
    if (passkeyErrorContext) {
      chrome.storage.session.remove('passkeyErrorContext');
      showPasskeyErrorPage(passkeyErrorContext);
      return;
    }
    if (passkeySelectContext) {
      chrome.storage.session.remove('passkeySelectContext');
      showPasskeySelectPage(passkeySelectContext);
      return;
    }
    if (passkeyChooserContext) {
      chrome.storage.session.remove('passkeyChooserContext');
      showPasskeyChooserPage(passkeyChooserContext);
      return;
    }

    chrome.tabs.query({ active: true, currentWindow: true })
      .then(tabs => {
        activeTab = tabs[0];

        let mainURL = new URL(activeTab.url);

        if (mainURL.host == "") {
          notRegularPage(activeTab.url, mainURL.protocol);
          return;
        }

        if (mainURL.protocol != "https:") {
          if (mainURL.protocol == "http:") {
            document.querySelector("#danger-http").style.display = "block";
          } else {

            notRegularPage(activeTab.url, mainURL.protocol);
            return;
          }
        }

        let mainUrlFrames = [];  // do we need it?

        chrome.webNavigation.getAllFrames({ tabId: activeTab.id })
          .then(frameList => {
            for (let frame of frameList) {
              let frameURL = new URL(frame.url);
              if ((frameURL.host !== "") || (frameURL.protocol == "https:")) {
                validFrames.push(frame);
                if (frameURL.host == mainURL.host) {
                  mainUrlFrames.push(frame);
                }
              }
            }

            if (mainUrlFrames.length == 0) {
              notRegularPage(activeTab.url);
              return;
            }
            for (let frame of validFrames) {
              installScript(activeTab, frame)
            }
          })
          .catch(err => {
            consoleLog('catch 105');
            consoleLog(err);

          })
      });
  })
  .catch(err => {
    consoleLog('catch 106');
    consoleLog(err);
  });
