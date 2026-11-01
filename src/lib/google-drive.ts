import { google, type drive_v3 } from "googleapis";
import { createReadStream, createWriteStream } from "fs";
import { stat } from "fs/promises";
import { db } from "@/lib/db";
import { appSettings } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

const FOLDER_NAME = "CoolWP Backups";

// Küçük metadata çağrıları (list/create-folder/permission/delete) için kısa timeout —
// bunlar network koptuğunda saniyeler içinde hata vermeli, sonsuza kadar asılı kalmamalı.
const DRIVE_METADATA_TIMEOUT_MS = 20_000;
// Büyük dosya yükleme/indirme — gaxios'un varsayılan timeout'u YOK (sınırsız), bu yüzden
// ağ kesintisinde istek gerçekten sonsuza kadar asılı kalabiliyordu (Faz 21 kök neden fix'i).
const DRIVE_TRANSFER_TIMEOUT_MS = 45 * 60 * 1000; // 45 dk

/** Bir promise'i verilen sürede tamamlanmazsa reddeder — gaxios'un kendi `timeout`
 * seçeneği stream body'lerde her zaman garanti etmeyebileceği için ek güvenlik katmanı. */
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} zaman aşımına uğradı (${Math.round(ms / 60000)} dk)`)), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); }
    );
  });
}

/** Drive istemcisi oluşturur.
 *  Öncelik: env service account → DB service account → DB OAuth refresh_token */
async function getDriveClient() {
  // 1. Env service account
  if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
    return buildServiceAccountClient(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
  }

  // 2. DB service account
  const [saRow] = await db.select().from(appSettings).where(eq(appSettings.key, "google_drive_json"));
  if (saRow?.value) {
    return buildServiceAccountClient(saRow.value);
  }

  // 3. DB OAuth (kişisel Drive)
  const [oauthRow] = await db.select().from(appSettings).where(eq(appSettings.key, "google_drive_oauth"));
  if (oauthRow?.value) {
    return buildOAuthClient(oauthRow.value);
  }

  throw new Error("Google Drive yapılandırılmamış. Ayarlar sayfasından bağlayın.");
}

function buildServiceAccountClient(credentialsJson: string) {
  const credentials = JSON.parse(credentialsJson);
  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: ["https://www.googleapis.com/auth/drive.file"],
  });
  return google.drive({ version: "v3", auth });
}

function buildOAuthClient(oauthJson: string) {
  const { refresh_token, client_id, client_secret } = JSON.parse(oauthJson) as {
    refresh_token: string;
    client_id: string;
    client_secret: string;
  };
  const oauth2 = new google.auth.OAuth2(client_id, client_secret);
  oauth2.setCredentials({ refresh_token });
  return google.drive({ version: "v3", auth: oauth2 });
}

/** Yedekler klasörünü bulur veya oluşturur */
async function getOrCreateFolder(drive: ReturnType<typeof google.drive>): Promise<string> {
  const res = await withTimeout(
    drive.files.list({
      q: `name='${FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`,
      fields: "files(id)",
      spaces: "drive",
    }, { timeout: DRIVE_METADATA_TIMEOUT_MS }),
    DRIVE_METADATA_TIMEOUT_MS, "Drive klasör arama"
  );
  if (res.data.files?.length) return res.data.files[0].id!;

  const folder = await withTimeout(
    drive.files.create({
      requestBody: { name: FOLDER_NAME, mimeType: "application/vnd.google-apps.folder" },
      fields: "id",
    }, { timeout: DRIVE_METADATA_TIMEOUT_MS }),
    DRIVE_METADATA_TIMEOUT_MS, "Drive klasör oluşturma"
  );
  return folder.data.id!;
}

export interface DriveUploadResult {
  fileId: string;
  webViewLink: string;
  downloadLink: string;
}

export async function uploadToDrive(
  filePath: string,
  fileName: string,
  mimeType = "application/gzip",
  onLog?: (message: string) => Promise<void> | void
): Promise<DriveUploadResult> {
  const safeLog = async (msg: string) => { try { await onLog?.(msg); } catch {} };
  const drive = await getDriveClient();
  const folderId = await getOrCreateFolder(drive);

  const { size: totalBytes } = await stat(filePath);
  // Diskten DOĞRUDAN stream ediliyor (önceden tüm dosya önce Buffer'a okunuyordu —
  // büyük yedeklerde (GB seviyesi) bu, sunucunun RAM'ini gereksiz yere zorluyordu).
  const stream = createReadStream(filePath);

  await safeLog(`Google Drive'a yükleniyor: ${fileName} (${(totalBytes / 1024 / 1024).toFixed(2)} MB)`);

  // Faz 26 — büyük yüklemelerde uzun süre hiçbir log görünmemesi "donmuş" gibi
  // görünmesine sebep oluyordu; googleapis'in `onUploadProgress` callback'i ile
  // gerçek zamanlı ilerleme (% olarak, en fazla her %20'de bir) loglanıyor.
  let lastLoggedPct = -1;
  const onUploadProgress = ({ bytesRead }: { bytesRead: number }) => {
    if (!totalBytes) return;
    const pct = Math.floor((bytesRead / totalBytes) * 100);
    if (pct >= lastLoggedPct + 20 || pct === 100) {
      lastLoggedPct = pct;
      safeLog(`Yükleme ilerlemesi: %${Math.min(pct, 100)}`);
    }
  };

  const file = await withTimeout(
    drive.files.create({
      requestBody: { name: fileName, parents: [folderId] },
      media: { mimeType, body: stream },
      fields: "id,webViewLink",
    }, { timeout: DRIVE_TRANSFER_TIMEOUT_MS, onUploadProgress }),
    DRIVE_TRANSFER_TIMEOUT_MS, "Google Drive yükleme"
  );
  await safeLog("Google Drive yüklemesi tamamlandı");

  const fileId = file.data.id!;
  // Faz 34 güvenlik düzeltmesi: önceden her yedek dosyası otomatik olarak
  // "anyone/reader" (bağlantıyı bilen HERKES görüntüleyebilir) yapılıyordu —
  // yedekler tam WP veritabanı dökümü + dosyaları (kullanıcı e-postaları,
  // parola hash'leri, wp-config.php DB bilgileri) içerdiğinden bu gereksiz
  // bir açık uçtu. Panelin kendi indirme/görüntüleme akışları ZATEN kendi
  // servis hesabı/OAuth kimlik bilgileriyle authenticated API erişimi
  // kullanıyor (downloadFromDrive/downloadFromDriveToFile) — herkese açık
  // paylaşıma hiç ihtiyaç yok. Dosya artık varsayılan (sadece sahip hesap
  // erişebilir) izinlerle kalıyor.

  return {
    fileId,
    webViewLink: file.data.webViewLink ?? `https://drive.google.com/file/d/${fileId}/view`,
    downloadLink: `https://drive.google.com/uc?export=download&id=${fileId}`,
  };
}

export interface DriveBackupFile {
  fileId: string;
  name: string;
  createdTime: string;
  size: number | null;
  webViewLink: string;
}

/**
 * "CoolWP Backups" klasöründeki TÜM dosyaları listeler (Faz 22 — çapraz panel
 * yedek görünürlüğü). Birden fazla panel/makine AYNI Drive kimlik bilgileriyle
 * (aynı servis hesabı JSON'u veya aynı bağlı Google hesabı) yapılandırılmışsa,
 * hangi panelin yüklediğine bakılmaksızın bu klasördeki her dosya görünür —
 * çünkü Drive tarafında tek bir klasör/hesap paylaşılıyor demektir.
 */
export async function listBackupFolderFiles(): Promise<DriveBackupFile[]> {
  const drive = await getDriveClient();
  const folderId = await getOrCreateFolder(drive);
  // Sayfalama: 1000'den fazla dosya varsa sonraki sayfalar da okunur
  // (önceden sadece ilk sayfa okunuyor, eski yedekler hiç görünmüyordu).
  const allFiles: drive_v3.Schema$File[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 50; page++) {
    const res = await withTimeout(
      drive.files.list({
        q: `'${folderId}' in parents and trashed=false`,
        fields: "nextPageToken,files(id,name,createdTime,size,webViewLink)",
        orderBy: "createdTime desc",
        pageSize: 1000,
        spaces: "drive",
        pageToken,
      }, { timeout: DRIVE_METADATA_TIMEOUT_MS }),
      DRIVE_METADATA_TIMEOUT_MS, "Drive yedek klasörü listeleme"
    );
    allFiles.push(...(res.data.files ?? []));
    pageToken = res.data.nextPageToken ?? undefined;
    if (!pageToken) break;
  }
  return allFiles.map((f) => ({
    fileId: f.id!,
    name: f.name!,
    createdTime: f.createdTime!,
    size: f.size ? Number(f.size) : null,
    webViewLink: f.webViewLink ?? `https://drive.google.com/file/d/${f.id}/view`,
  }));
}

/** Drive'dan tek bir dosyayı siler (panelden yedek silindiğinde kullanılır) */
export async function deleteFromDrive(fileId: string): Promise<void> {
  const drive = await getDriveClient();
  await withTimeout(
    drive.files.delete({ fileId }, { timeout: DRIVE_METADATA_TIMEOUT_MS }),
    DRIVE_METADATA_TIMEOUT_MS, "Drive silme"
  );
}

/** Drive yapılandırılmış mı? */
export async function isDriveConfigured(): Promise<boolean> {
  if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) return true;
  const [sa] = await db.select().from(appSettings).where(eq(appSettings.key, "google_drive_json"));
  if (sa?.value) return true;
  const [oa] = await db.select().from(appSettings).where(eq(appSettings.key, "google_drive_oauth"));
  return !!oa?.value;
}

/** Bağlı Drive hesabı bilgisini döner */
export async function getDriveAccountInfo(): Promise<{
  configured: boolean;
  type: "service_account" | "oauth" | "env" | null;
  email: string | null;
}> {
  if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
    try {
      const { client_email } = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
      return { configured: true, type: "env", email: client_email ?? null };
    } catch { return { configured: true, type: "env", email: null }; }
  }

  const [sa] = await db.select().from(appSettings).where(eq(appSettings.key, "google_drive_json"));
  if (sa?.value) {
    try {
      const { client_email } = JSON.parse(sa.value);
      return { configured: true, type: "service_account", email: client_email ?? null };
    } catch { return { configured: true, type: "service_account", email: null }; }
  }

  const [oa] = await db.select().from(appSettings).where(eq(appSettings.key, "google_drive_oauth"));
  if (oa?.value) {
    try {
      const { email } = JSON.parse(oa.value);
      return { configured: true, type: "oauth", email: email ?? null };
    } catch { return { configured: true, type: "oauth", email: null }; }
  }

  return { configured: false, type: null, email: null };
}

/** Verilen credentials ile bağlantı testi */
export async function testDriveConnection(credentialsJson?: string): Promise<boolean> {
  try {
    const drive = credentialsJson
      ? buildServiceAccountClient(credentialsJson)
      : await getDriveClient();
    await withTimeout(
      drive.files.list({ q: "trashed=false", pageSize: 1, fields: "files(id)" }, { timeout: DRIVE_METADATA_TIMEOUT_MS }),
      DRIVE_METADATA_TIMEOUT_MS, "Drive bağlantı testi"
    );
    return true;
  } catch { return false; }
}

/** Google Drive'dan dosya indirir (Buffer olarak döner) — küçük dosyalar için
 *  (tekil kullanıcı indirmesi). Büyük/GB seviyesi dosyalar (restore akışı)
 *  için `downloadFromDriveToFile` kullanın — bellek + ilerleme görünürlüğü
 *  açısından daha uygun (Faz 28). */
export async function downloadFromDrive(fileId: string): Promise<Buffer> {
  const drive = await getDriveClient();
  const res = await withTimeout(
    drive.files.get(
      { fileId, alt: "media" },
      { responseType: "arraybuffer", timeout: DRIVE_TRANSFER_TIMEOUT_MS }
    ),
    DRIVE_TRANSFER_TIMEOUT_MS, "Google Drive indirme"
  );
  return Buffer.from(res.data as ArrayBuffer);
}

/**
 * Google Drive'dan dosyayı DOĞRUDAN diske stream eder (bellekte tutmaz) ve
 * ilerlemeyi (%20 aralıklarla) `onProgress` ile bildirir. Faz 28 — restore
 * akışında büyük (GB seviyesi) dosyalar tamamı belleğe alınıp sonra diske
 * yazılıyordu; hem RAM baskısı yaratıyordu hem de indirme sırasında HİÇ log
 * görünmediği için (Faz 26'da upload/SFTP tarafı düzeltilmişti, restore'daki
 * Drive indirme adımı gözden kaçmıştı) kullanıcıya "donmuş" gibi görünüyordu.
 */
export async function downloadFromDriveToFile(
  fileId: string,
  destPath: string,
  onProgress?: (pct: number) => void
): Promise<number> {
  const drive = await getDriveClient();

  let totalBytes = 0;
  try {
    const meta = await withTimeout(
      drive.files.get({ fileId, fields: "size" }, { timeout: DRIVE_METADATA_TIMEOUT_MS }),
      DRIVE_METADATA_TIMEOUT_MS, "Drive dosya bilgisi"
    );
    totalBytes = Number(meta.data.size) || 0;
  } catch {
    // Boyut alınamazsa ilerleme % gösterilemez ama indirme devam eder
  }

  const res = await withTimeout(
    drive.files.get(
      { fileId, alt: "media" },
      { responseType: "stream", timeout: DRIVE_TRANSFER_TIMEOUT_MS }
    ),
    DRIVE_TRANSFER_TIMEOUT_MS, "Google Drive indirme"
  );

  let received = 0;
  let lastLoggedPct = -1;
  await new Promise<void>((resolve, reject) => {
    const writeStream = createWriteStream(destPath);
    const readStream = res.data as NodeJS.ReadableStream;
    readStream.on("data", (chunk: Buffer) => {
      received += chunk.length;
      if (totalBytes && onProgress) {
        const pct = Math.floor((received / totalBytes) * 100);
        if (pct >= lastLoggedPct + 20 || pct === 100) {
          lastLoggedPct = pct;
          onProgress(pct);
        }
      }
    });
    // Okuma hatasında yazma akışı da kapatılsın (dosya tanıtıcısı sızmasın)
    readStream.on("error", (err) => { writeStream.destroy(); reject(err); });
    writeStream.on("error", reject);
    writeStream.on("finish", resolve);
    readStream.pipe(writeStream);
  });

  return received;
}
