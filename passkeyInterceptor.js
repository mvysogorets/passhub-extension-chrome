
'use strict';

(function () {

  const consoleLog = console.log;
  // const consoleLog = () => { };


  const originalCreate = navigator.credentials.create.bind(navigator.credentials);
  const originalGet = navigator.credentials.get.bind(navigator.credentials);

  consoleLog("Hello 576");

  navigator.credentials.create = async function (options) {
    consoleLog('PassHub: Intercepted credentials.create', options);

    if (!options || !options.publicKey) {
      return originalCreate(options);
    }

    consoleLog('Interceptor create() arg ', options);

    const publicKey = options.publicKey;
    const siteName = publicKey.rp?.name || publicKey.rp?.id || window.location.hostname;
    const userName = publicKey.user?.name || '';

    // JSON/clone-safe copy for PassHub: no AbortSignal, binary fields -> base64url.
    // `options` itself stays untouched so originalCreate(options) still works.
    const serializedOptions = {
      publicKey: {
        rp: publicKey.rp ? { id: publicKey.rp.id, name: publicKey.rp.name } : undefined,
        user: publicKey.user ? {
          id: arrayBufferToBase64(publicKey.user.id),
          name: publicKey.user.name,
          displayName: publicKey.user.displayName
        } : undefined,
        challenge: arrayBufferToBase64(publicKey.challenge),
        pubKeyCredParams: (publicKey.pubKeyCredParams || []).map(p => ({ type: p.type, alg: p.alg })),
        excludeCredentials: (publicKey.excludeCredentials || []).map(c => ({
          type: c.type,
          id: arrayBufferToBase64(c.id),
          transports: c.transports ? Array.from(c.transports) : []
        })),
        authenticatorSelection: publicKey.authenticatorSelection
          ? JSON.parse(JSON.stringify(publicKey.authenticatorSelection)) : undefined,
        attestation: publicKey.attestation,
        timeout: publicKey.timeout
      }
    };

    const response = await showPasskeyChooser('create', siteName, userName, serializedOptions);
    if (response?.id === 'passkey-create-response' && !response.response) {
      throw new DOMException(`PassHub: ${response.error || 'passkey creation failed'}`, 'NotAllowedError');
    }
    if (response?.id === 'passkey-create-response') {

      const r = response.response;
      const clientDataJSON = base64ToArrayBuffer(r.response.clientDataJSON);
      const attestationObject = base64ToArrayBuffer(r.response.attestationObject);
      const id = normalizeBase64Url(r.id);


      const { authenticatorData, publicKey, publicKeyAlgorithm } = extractAuthData(attestationObject);
      // PublicKeyCredential look-alike: libraries (e.g. simplewebauthn) call its methods

      const responseToCreateRequest = {
        id,
        rawId: base64ToArrayBuffer(r.rawId),
        type: 'public-key',
        authenticatorAttachment: 'platform',
        getClientExtensionResults() {
          //          return { credProps: { rk: true } };
          return {}
        },
        /*        
                toJSON() {
                  return {
                    id,
                    rawId: id,
                    type: 'public-key',
                    authenticatorAttachment: 'platform',
                    clientExtensionResults: {},
                    //            clientExtensionResults: { credProps: { rk: true } },
                    response: {
                      clientDataJSON: normalizeBase64Url(r.response.clientDataJSON),
                      attestationObject: normalizeBase64Url(r.response.attestationObject),
                      transports: ['internal'],
                      authenticatorData: normalizeBase64Url(arrayBufferToBase64(authenticatorData)),
                      publicKey: publicKey ? normalizeBase64Url(arrayBufferToBase64(publicKey)) : undefined,
                      publicKeyAlgorithm
                    }
                  };
                },
        */

        response: {
          clientDataJSON,
          attestationObject,
          getTransports() {
            consoleLog('getTransportsa() called')
            return ['internal'];
          },
          getAuthenticatorData() {
            consoleLog('getAuthenticatorData() called')
            return authenticatorData;
          },
          getPublicKey() {
            consoleLog('getPublicKey() called')
            return publicKey;
          },
          getPublicKeyAlgorithm() {
            consoleLog('getPublicAlgorithm() called')
            return publicKeyAlgorithm;
          },
          getClientExtensionResults() {
            consoleLog('getClientExtensionResults() called')
            return {}; // no extensions
          }
        }
      };
      console.log('responseToCreateRequest', responseToCreateRequest);
      return responseToCreateRequest;
    }

    if (response === 'system') {
      return originalCreate(options);
    }
    if (response === 'passhub') {
      return true; // do nothing
    }

    if (response === 'cancel' || response === 'dismissed') {
      throw new DOMException('User cancelled', 'NotAllowedError');
    }

    if (response === 'rp.id error') {
      throw new DOMException('Wrong request: illegal rp.Id', 'NotAllowedError');
    }
    throw new DOMException('137', 'NotAllowedError');

  };

  /**
  * Intercept passkey use (authentication).
   */
  navigator.credentials.get = async function (options) {
    consoleLog('PassHub: Intercepted credentials.get', options);

    // Let the browser handle Conditional UI (autofill).
    if (options && options.mediation === 'conditional') {
      return originalGet(options);
    }

    if (!options || !options.publicKey) {
      return originalGet(options);
    }

    consoleLog('Interceptor get() arg ', options);
    const publicKey = options.publicKey;
    const siteName = publicKey.rpId || window.location.hostname;

    // JSON-safe copy for PassHub (binary fields -> base64url); `options` stays intact for originalGet
    const serializedOptions = {
      publicKey: {
        rpId: publicKey.rpId,
        challenge: arrayBufferToBase64(publicKey.challenge),
        allowCredentials: (publicKey.allowCredentials || []).map(cred => ({
          id: arrayBufferToBase64(cred.id),
          type: cred.type
        })),
        userVerification: publicKey.userVerification || 'preferred'
      }
    };

    const choice = await showPasskeyChooser('get', siteName, '', serializedOptions);

    if (choice === 'system') {
      return originalGet(options);
    }
    if (choice === 'cancel' || choice === 'dismissed') {
      throw new DOMException('User cancelled', 'NotAllowedError');
    }

    if (choice === 'rp.id error') {
      throw new DOMException('Wrong request: illegal rp.Id', 'NotAllowedError');
    }

    // PassHub answered: { id: 'passkey-get-response', assertion | error }
    if (choice?.id === 'passkey-get-response') {
      if (choice.assertion) {
        const assertion = choice.assertion;
        /*        
                const challenge = serializedOptions.publicKey.challenge;
                const allowCredentials = serializedOptions.publicKey.allowCredentials
        */


        const authenticatorData = new Uint8Array(base64ToArrayBuffer(assertion.authenticatorData));
        /*        
                const clientData = JSON.parse(new TextDecoder().decode(base64ToArrayBuffer(assertion.clientDataJSON)));
        
                const flags = authenticatorData[32];
                const credentialId = normalizeBase64Url(assertion.credentialId);
        */
        // const allowedIds = (options.publicKey.allowCredentials || []).map(credential => normalizeBase64Url(credential.id));
        const userHandle = options?.publicKey?.allowCredentials?.length || !assertion.userHandle ? null : base64ToArrayBuffer(assertion.userHandle);

        /*        
                const credentialJson = {
                  id: credentialId,
                  rawId: credentialId,
                  response: {
                    clientDataJSON: normalizeBase64Url(assertion.clientDataJSON),
                    authenticatorData: normalizeBase64Url(assertion.authenticatorData),
                    signature: normalizeBase64Url(assertion.signature),
                    userHandle: userHandle ? arrayBufferToBase64(userHandle) : null
                  },
                  authenticatorAttachment: "platform",
                  clientExtensionResults: {},
                  type: 'public-key'
                };
        */

        const credentialIdString = normalizeBase64Url(assertion.credentialId);

        const getResponse = {
          id: credentialIdString,
          rawId: base64ToArrayBuffer(normalizeBase64Url(assertion.credentialId)),
          type: 'public-key',
          authenticatorAttachment: "platform",
          getClientExtensionResults() {
            return {};
          },
          toJSON() {
            return {
              id: credentialIdString,
              rawId: credentialIdString,
              response: {
                clientDataJSON: normalizeBase64Url(assertion.clientDataJSON),
                authenticatorData: normalizeBase64Url(assertion.authenticatorData),
                signature: normalizeBase64Url(assertion.signature),
                userHandle: userHandle ? arrayBufferToBase64(userHandle) : null
              },
              authenticatorAttachment: "platform",
              clientExtensionResults: {},
              type: 'public-key'
            }
          },
          response: {
            authenticatorData: authenticatorData.buffer,
            clientDataJSON: base64ToArrayBuffer(assertion.clientDataJSON),
            signature: base64ToArrayBuffer(assertion.signature),
            userHandle
          }
        };

        console.log('getResponse', getResponse);
        return getResponse;
      }
      /*        
                id: credentialIdString,
                rawId: base64ToArrayBuffer(normalizeBase64Url(assertion.credentialId)),
                type: 'public-key',
                authenticatorAttachment: "platform",
                getClientExtensionResults() {
                  return {};
                },
                toJSON() {
                  return {
                    id: credentialIdString,
                    rawId: credentialIdString,
                    response: {
                      clientDataJSON: normalizeBase64Url(assertion.clientDataJSON),
                      authenticatorData: normalizeBase64Url(assertion.authenticatorData),
                      signature: normalizeBase64Url(assertion.signature),
                      userHandle: userHandle ? arrayBufferToBase64(userHandle) : null
                    },
                    authenticatorAttachment: "platform",
                    clientExtensionResults: {},
                    type: 'public-key'
                  }
                },
                response: {
                  authenticatorData: authenticatorData.buffer,
                  clientDataJSON: base64ToArrayBuffer(assertion.clientDataJSON),
                  signature: base64ToArrayBuffer(assertion.signature),
                  userHandle
                }
              };
      */
      /*        
      
              return reconstructCredential(choice.assertion, 'get', {
                challenge: serializedOptions.publicKey.challenge,
                allowCredentials: serializedOptions.publicKey.allowCredentials
              });
      */
    }



    throw new DOMException(`PassHub: ${choice.error || 'passkey authentication failed'}`, 'NotAllowedError');
  }

  /**
  * Returns Promise<'passhub' | 'system' | 'cancel' | 'dismissed'>;
  * 'dismissed' = popup closed without using any of its buttons.
   */
  function showPasskeyChooser(mode, siteName, userName, options) {

    return new Promise((resolve) => {

      const requestId = crypto.randomUUID();

      const resultHandler = (event) => {
        if (event.source !== window) return;
        if (event.data?.id === 'passkey-create-response' || event.data?.id === 'passkey-get-response') {
          if (event.data.requestId && event.data.requestId !== requestId) return; // answer to another request
          window.removeEventListener('message', resultHandler);
          resolve(event.data);
        }

        if (event.data?.type !== 'passhub-passkey-chooser-result') return;
        if (event.data.requestId !== requestId) return;
        window.removeEventListener('message', resultHandler);
        resolve(event.data.choice);
      };
      window.addEventListener('message', resultHandler);

      // Hand the passkey options and page URL to passkeyUrlBridge (ISOLATED world).

      window.postMessage({
        type: 'passhub-passkey-chooser',
        requestId,
        mode,
        //        passkey: serializePasskeyOptions(options?.publicKey),
        options,
        origin: window.location.origin
      }, '*');

      /*
      
            window.postMessage({
              type: 'passhub-passkey-chooser',
              requestId,
              mode,
              passkey: serializePasskeyOptions(options?.publicKey),
              url: window.location.href
            }, '*');
      */

      //      document.documentElement.appendChild(iframe);
    });
  }
  /*
    // Binary fields become base64url so the data is plain JSON-safe.
    function serializePasskeyOptions(publicKey) {
      if (!publicKey) return null;
      const toB64 = (v) => (v ? arrayBufferToBase64(v) : null);
      return {
        rpId: publicKey.rpId || publicKey.rp?.id || window.location.hostname,
        rpName: publicKey.rp?.name || null,
        user: publicKey.user ? {
          id: toB64(publicKey.user.id),
          name: publicKey.user.name || '',
          displayName: publicKey.user.displayName || ''
        } : null,
        challenge: toB64(publicKey.challenge),
        allowCredentials: (publicKey.allowCredentials || []).map(c => ({ id: toB64(c.id), type: c.type })),
        userVerification: publicKey.userVerification || null
      };
    }
  */
  /**
   * Bridge: postMessage → contentScript → background
   */
  function sendToExtension(message) {
    return new Promise((resolve, reject) => {
      const requestId = Math.random().toString(36).slice(2);

      function listener(event) {
        if (event.source !== window) return;
        if (!event.data || event.data.type !== 'passhub-response') return;
        if (event.data.requestId !== requestId) return;
        window.removeEventListener('message', listener);
        resolve(event.data.response);
      }

      window.addEventListener('message', listener);
      window.postMessage({ type: 'passhub-request', requestId, ...message }, '*');

      setTimeout(() => {
        window.removeEventListener('message', listener);
        reject(new Error('PassHub request timeout'));
      }, 60000);
    });
  }


  /**
   * Utilities
    */




  function arrayBufferToBase64(buffer) {

    const uint8Array = new Uint8Array(buffer);
    return uint8Array.toBase64({ alphabet: "base64url" });

    /*    
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  */
  }


  function base64ToArrayBuffer(base64string) {

    return Uint8Array.fromBase64(base64string, { alphabet: "base64url" }).buffer;
    /*
    
        // Restore padding.
        base64 = base64.replace(/-/g, '+').replace(/_/g, '/');
        while (base64.length % 4 !== 0) {
          base64 += '=';
        }
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        return bytes.buffer;
    */
  }

  // attestationObject is a CBOR map {fmt, attStmt, authData}. Returns the authData bytes, the
  // credential public key in SubjectPublicKeyInfo (DER) form and its COSE algorithm.
  // Binary values are ArrayBuffers; publicKey is null for algorithms other than ES256 and RS256.
  function extractAuthData(attestationObject) {
    // CBOR text string "authData": head 0x68 (text, length 8) and the characters
    const key = [0x68, ...new TextEncoder().encode('authData')];
    const bytes = new Uint8Array(attestationObject);
    const start = bytes.findIndex((_, i) => key.every((b, j) => bytes[i + j] === b));
    if (start < 0) throw new DOMException('PassHub: authData missing in attestationObject', 'NotAllowedError');
    const authData = decodeCbor(bytes, start + key.length).value;

    // authData: rpIdHash (32), flags (1), counter (4), aaguid (16), credential id length (2),
    // credential id, COSE public key
    const credentialIdLength = (authData[53] << 8) | authData[54];
    const coseKey = decodeCbor(authData, 55 + credentialIdLength).value;
    const publicKeyAlgorithm = coseKey.get(3);

    return {
      // slice() copies, so the buffer holds authData only
      authenticatorData: authData.slice().buffer,
      publicKey: coseToSpki(coseKey),
      publicKeyAlgorithm
    };
  }

  // Minimal CBOR decoder for the types used here: integers, byte strings and maps.
  function decodeCbor(bytes, offset) {
    const head = bytes[offset++];
    const majorType = head >> 5;
    let argument = head & 0x1f;
    if (argument > 25) throw new DOMException('PassHub: unsupported CBOR value', 'NotAllowedError');
    if (argument === 24) {
      argument = bytes[offset++];
    } else if (argument === 25) {
      argument = (bytes[offset++] << 8) | bytes[offset++];
    }

    if (majorType === 0) return { value: argument, offset };
    if (majorType === 1) return { value: -1 - argument, offset };
    if (majorType === 2) return { value: bytes.subarray(offset, offset + argument), offset: offset + argument };
    if (majorType === 5) {
      const map = new Map();
      for (let i = 0; i < argument; i++) {
        const k = decodeCbor(bytes, offset);
        const v = decodeCbor(bytes, k.offset);
        map.set(k.value, v.value);
        offset = v.offset;
      }
      return { value: map, offset };
    }
    throw new DOMException('PassHub: unsupported CBOR value', 'NotAllowedError');
  }

  // COSE_Key -> SubjectPublicKeyInfo, the format getPublicKey() has to return
  function coseToSpki(coseKey) {
    const algorithm = coseKey.get(3);

    if (algorithm === -7) { // ES256: fixed P-256 header, then the uncompressed point 04 || x || y
      const header = Uint8Array.fromHex('3059301306072a8648ce3d020106082a8648ce3d03010703420004');
      return new Uint8Array([...header, ...coseKey.get(-2), ...coseKey.get(-3)]).buffer;
    }

    if (algorithm === -257) { // RS256
      const der = (tag, content) => {
        const n = content.length;
        const length = n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 0xff];
        return [tag, ...length, ...content];
      };
      // INTEGER is signed: a leading zero keeps a value with the high bit set positive
      const integer = value => der(0x02, value[0] & 0x80 ? [0, ...value] : [...value]);
      const rsaEncryption = Uint8Array.fromHex('300d06092a864886f70d0101010500');
      const rsaKey = der(0x30, [...integer(coseKey.get(-1)), ...integer(coseKey.get(-2))]);
      return new Uint8Array(der(0x30, [...rsaEncryption, ...der(0x03, [0, ...rsaKey])])).buffer;
    }

    return null;
  }

  function normalizeBase64Url(base64) {
    return base64
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  }
  /*
    function responseToError(response) {
      if (response.errorName === 'SecurityError' ||
        response.errorName === 'NotSupportedError' ||
        response.errorName === 'InvalidStateError') {
        return new DOMException(response.error, response.errorName);
      }
      if (response.errorName === 'TypeError') {
        return new TypeError(response.error);
      }
      return new Error(response.error);
    }
  */

  function reconstructCredential(data, type, request = {}) {
    if (type === 'create') {
      /*
      // PublicKeyCredential for registration.
      return {
        id: normalizeBase64Url(data.credentialId),
        rawId: base64ToArrayBuffer(data.credentialId),
        type: 'public-key',
        authenticatorAttachment: null,
        getClientExtensionResults() {
          return { credProps: { rk: true } };
        },
        response: {
          clientDataJSON: base64ToArrayBuffer(data.clientDataJSON),
          attestationObject: base64ToArrayBuffer(data.attestationObject),
          getTransports() {
            return [];
          }
        }
      };
      */
    } else {
      // PublicKeyCredential for authentication.
      const authenticatorData = new Uint8Array(base64ToArrayBuffer(data.authenticatorData));
      const clientData = JSON.parse(new TextDecoder().decode(base64ToArrayBuffer(data.clientDataJSON)));
      const flags = authenticatorData[32];
      const credentialId = normalizeBase64Url(data.credentialId);
      const allowedIds = (request.allowCredentials || []).map(credential => normalizeBase64Url(credential.id));
      const userHandle = allowedIds.length || !data.userHandle
        ? null
        : base64ToArrayBuffer(data.userHandle);
      const credentialJson = {
        id: credentialId,
        rawId: credentialId,
        response: {
          clientDataJSON: normalizeBase64Url(data.clientDataJSON),
          authenticatorData: normalizeBase64Url(data.authenticatorData),
          signature: normalizeBase64Url(data.signature),
          userHandle: userHandle ? arrayBufferToBase64(userHandle) : null
        },
        authenticatorAttachment: "platform",
        clientExtensionResults: {},
        type: 'public-key'
      };
      return {
        id: credentialId,
        rawId: base64ToArrayBuffer(data.credentialId),
        type: 'public-key',
        authenticatorAttachment: "platform",
        getClientExtensionResults() {
          return {};
        },
        toJSON() {
          return credentialJson;
        },
        response: {
          clientDataJSON: base64ToArrayBuffer(data.clientDataJSON),
          authenticatorData: authenticatorData.buffer,
          signature: base64ToArrayBuffer(data.signature),
          userHandle
        }
      };
    }
  }

})();
