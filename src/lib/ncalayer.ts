'use client';

/**
 * Browser WebSocket client for Kazakhstan NCALayer (НУЦ РК) local signing daemon.
 * Standard endpoint: wss://127.0.0.1:13579/
 * Module: kz.gov.pki.knca.commonUtils -> createCMSSignatureFromBase64
 */

const NCALAYER_URL = 'wss://127.0.0.1:13579/';

export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export type NcaLayerSignResult =
  | { ok: true; cmsSignature: string }
  | { ok: false; error: string; notRunning?: boolean; cancelled?: boolean };

export function signTextWithNcaLayer(canonicalText: string): Promise<NcaLayerSignResult> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') {
      resolve({
        ok: false,
        error: 'WebSocket недоступен в текущем браузере.',
        notRunning: true,
      });
      return;
    }

    let settled = false;
    let ws: WebSocket | null = null;

    const finish = (res: NcaLayerSignResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(connectTimer);
      try {
        ws?.close();
      } catch {
        // ignore close error
      }
      resolve(res);
    };

    const connectTimer = setTimeout(() => {
      finish({
        ok: false,
        notRunning: true,
        error:
          'Не удалось подключиться к NCALayer (wss://127.0.0.1:13579). Убедитесь, что программа NCALayer запущена на компьютере, либо используйте подпись ЭП портала etecSpace.',
      });
    }, 5500);

    try {
      ws = new WebSocket(NCALAYER_URL);
    } catch {
      finish({
        ok: false,
        notRunning: true,
        error:
          'Браузер заблокировал подключение к локальному NCALayer. Запустите NCALayer или используйте подпись ЭП портала etecSpace.',
      });
      return;
    }

    ws.onopen = () => {
      clearTimeout(connectTimer);
      const base64Data = utf8ToBase64(canonicalText);
      const request = {
        module: 'kz.gov.pki.knca.commonUtils',
        method: 'createCMSSignatureFromBase64',
        args: ['PKCS12', 'SIGNATURE', base64Data, true],
      };
      ws?.send(JSON.stringify(request));
    };

    ws.onerror = () => {
      finish({
        ok: false,
        notRunning: true,
        error:
          'NCALayer не запущен на этом устройстве. Запустите NCALayer (НУЦ РК) и повторите попытку, либо нажмите «Подписать ЭП портала».',
      });
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(String(event.data || '{}')) as {
          code?: string;
          message?: string;
          responseObject?: string;
        };

        // Ignore initial handshake banner from NCALayer (contains result/version without code)
        if (!data.code && !data.responseObject) {
          return;
        }

        if (data.code === '200' && data.responseObject) {
          finish({ ok: true, cmsSignature: data.responseObject });
          return;
        }

        if (
          data.message &&
          /action\.canceled|cancel/i.test(data.message)
        ) {
          finish({
            ok: false,
            cancelled: true,
            error: 'Подписание в NCALayer отменено пользователем.',
          });
          return;
        }

        finish({
          ok: false,
          error: data.message || `Ошибка NCALayer (код ${data.code || 'unknown'})`,
        });
      } catch {
        finish({
          ok: false,
          error: 'Получен некорректный ответ от NCALayer.',
        });
      }
    };

    ws.onclose = () => {
      if (!settled) {
        finish({
          ok: false,
          notRunning: true,
          error: 'Соединение с NCALayer закрыто до завершения подписи.',
        });
      }
    };
  });
}
