---
title: Odbiór plików
description: Co aplikacja otrzymuje po płatności, kiedy i na jak długo - job.completed, onCompleted i pomocnik pobierania, Partner API i webhook job.paid - oraz jak pliki przechowywać, pokazywać, zapisywać i udostępniać.
documents: [app-embed, embed-protocol, partner-api]
sourceHash: '175492d1e4c3'
sidebar:
  label: Odbiór plików
  order: 3
---

Po zapłacie Snap4ID dostarcza do aplikacji **wszystkie** pliki zamówienia, niezależnie od tego, co pokazuje ekran
końcowy. Pliki nie są przechowywane za Państwa: linki w dostawie wygasają razem ze zleceniem po **30 dniach**, więc
aplikacja (lub backend) musi je pobrać i zapisać.

## Ścieżki dostarczenia

```mermaid
flowchart LR
  SV[Snap4ID]
  subgraph phone[Telefon użytkownika]
    P[Strona Snap4ID]
    H[Państwa aplikacja]
    F[(Pamięć aplikacji)]
    P -->|"job.completed (mostek)"| H
    H -->|pobranie każdego url| F
  end
  B[Państwa backend]
  ST[(Pamięć serwera)]

  SV -->|opłacone, linki podpisane| P
  SV -.->|"webhook job.paid (opcjonalnie)"| B
  B -->|"Partner API GET job"| SV
  B -->|pobranie każdego url| ST
```

- **W aplikacji (zawsze):** strona wysyła `job.completed` przez mostek; aplikacja pobiera każdy plik.
- **W backendzie (opcjonalnie):** podpisany webhook `job.paid` informuje o opłaceniu zlecenia; backend odczytuje pliki
  zlecenia przez `getJob` w Partner API i je pobiera. Przydaje się, gdy pliki mają trafić także na Państwa serwery,
  albo do odzyskania dostawy, której aplikacja nie dokończyła.

## Co otrzymuje aplikacja: `job.completed`

Wysyłane, gdy zlecenie jest opłacone **i** każdy plik ma link; nigdy z niepełnym zestawem.

| Pole | Typ | Znaczenie |
| --- | --- | --- |
| `jobId` | string | opłacone zlecenie |
| `orderCode` | string | sześć znaków, widocznych dla użytkownika i podawanych wsparciu |
| `artifacts[]` | array | wszystkie pliki wynikowe zamówienia |
| `artifacts[].code` | string | kod pliku (stały dla dokumentu; używać jako klucza) |
| `artifacts[].title` | string | tytuł w języku sesji, do Państwa interfejsu |
| `artifacts[].mimeType` | string | `image/jpeg`, `image/png` lub `application/pdf` |
| `artifacts[].filename` | string | bezpieczna nazwa pliku do zapisu (litery, cyfry, `_ . -`) |
| `artifacts[].url` | string | ograniczony czasowo podpisany adres pobierania, zwykle w `storage.googleapis.com`; nieprzejrzysty (zob. niżej) |
| `artifacts[].expiresAt` | date-time | kiedy link przestaje działać: wygaśnięcie zlecenia, 30 dni od jego utworzenia |

```json
{
  "jobId": "eu-6f1c2b9e-3d4a-4b8f-9c2e-1a7d5e3f0b42",
  "orderCode": "7K3M9Q",
  "artifacts": [
    {
      "code": "photo-main",
      "title": "Zdjęcie do dowodu",
      "mimeType": "image/jpeg",
      "filename": "snap4id-photo.jpg",
      "url": "https://storage.googleapis.com/example-bucket/…/photo.jpg?GoogleAccessId=…&Expires=…&Signature=…",
      "expiresAt": "2026-12-24T12:00:00.000Z"
    }
  ]
}
```

O `url`: to ograniczony czasowo **podpisany adres pobierania**, obecnie link Google Cloud Storage w
`storage.googleapis.com` (podpis jest w parametrach zapytania). Należy traktować go jako nieprzejrzysty: nie
parsować, nie przepisywać ani nie skracać i nie zakładać hosta, który może się zmienić. Zwykłe HTTPS działa na iOS
(App Transport Security) i Androidzie bez dodatkowej konfiguracji; jeśli aplikacja, konfiguracja bezpieczeństwa
sieci, proxy lub zapora backendu ma listę dozwolonych hostów, należy dodać `storage.googleapis.com`. Plik jest
usuwany w `expiresAt` (wygaśnięcie zlecenia), niezależnie od tego, co wynika z linku.

Pełny schemat: [`job.completed`](/pl/reference/bridge-protocol/messages/#jobcompleted).

## Jakie pliki

Pliki to **pliki wynikowe** zamówionego dokumentu, określone w metadanych dokumentu Snap4ID. Dla zdjęcia do dowodu
lub paszportu są to zwykle:

| Plik | Typ |
| --- | --- |
| główne zdjęcie | JPG |
| arkusz do druku z kilkoma kopiami | JPG |
| ten sam arkusz do druku | PDF |
| zdjęcie z przezroczystym tłem | PNG |

Podglądy i miniatury nigdy nie są dostarczane. Zestaw i kody mogą różnić się między dokumentami i z czasem się
rozszerzać, dlatego nie należy zakładać stałej listy: przechodzić po `artifacts`, kluczować po `code`, a do
wyświetlania używać `mimeType` i `title`.

## Gwarancje

- **Co najmniej raz, nie dokładnie raz.** `job.completed` jest wysyłane przy każdym załadowaniu strony opłaconego
  zlecenia i ponownie przy jego otwarciu (`/embed/{partnerId}/job/{jobId}`). Dostawę należy zapisywać idempotentnie
  według `jobId` (i `code`).
- **Przetrwa przerwanie aplikacji.** Jeśli aplikacja zostanie przerwana przed zapisaniem plików, kolejne uruchomienie
  dostarczy je ponownie: komponent React Native otwiera opłacone, niedostarczone zlecenia w ukrytym WebView
  (`client.start()` + `<Snap4IdResume>`); host natywny robi to samo, otwierając ponownie adres zlecenia. Zob.
  [dostarczanie i odzyskiwanie](/pl/how-it-works/delivery-and-recovery/).
- **Linki żyją 30 dni** (`expiresAt`), potem zlecenie i jego pliki są usuwane. Należy kopiować pliki, nie trzymać
  linków.

## React Native: pomocnik pobierania komponentu

Komponent sam niczego nie pobiera. Pomocnika należy wywołać w `onCompleted`: kopiuje każdy plik do
`snap4id/<namespace>/jobs/<jobId>/` w katalogu dokumentów aplikacji, zapisuje je w rejestrze, pomija pliki już
zapisane i **zgłasza błąd, dopóki wszystkie nie zostaną zapisane**, więc komponent wywoła `onCompleted` ponownie
(wygasły link powoduje też ponowne otwarcie zlecenia w celu pobrania świeżych danych).

```ts
// src/snap4id.ts
export const snap4id = createSnap4IdClient({
  partnerId: 'your-partner-id',
  purchases: 'built-in',
  onCompleted: (completion) => snap4id.downloadArtifacts(completion), // idempotent by jobId
});
```

Zapisane pliki są dostępne w `client.downloads`: `list()` i `forJob(jobId)` zwracają promise z zapisanymi plikami;
`subscribe(listener)` wywołuje `listener(files)` z pełną, zaktualizowaną listą po każdej zmianie i zwraca funkcję
anulującą subskrypcję. Każdy plik ma postać `{ jobId, code, title, mimeType, filename, localUri, bytes }`.

```tsx
// A list that follows new deliveries.
const [files, setFiles] = useState<DownloadedFile[]>([]);
useEffect(() => {
  void snap4id.downloads.list().then(setFiles);
  return snap4id.downloads.subscribe(setFiles);
}, []);
```

```tsx
// Show a job's main photo, and save or share any file.
const files = await snap4id.downloads.forJob(jobId);
const photo = files.find((f) => f.mimeType === 'image/jpeg');

<Image source={{ uri: photo.localUri }} style={{ width: 120, height: 150 }} />;
await snap4id.files.save(jobId, photo.code);  // to the photo library
await snap4id.files.share(jobId, photo.code); // the system share sheet
```

`client.files` używa zapisanej kopii, a gdy jej nie ma, tymczasowej kopii z ostatniego linku zlecenia. Błędy są
zgłaszane jako wyjątki; w trakcie procesu komponent raportuje je jako `save_failed` / `share_failed`. Kompletny ekran
„Moje zdjęcia” jest w repozytorium SDK: [`examples/partner-app/src/photos.ts`](https://github.com/lradomski10m/snap4id-sdk/blob/main/examples/partner-app/src/photos.ts).

## Dowolna aplikacja natywna: pobranie z adresów

Po `job.completed` należy pobrać każdy `url` do pamięci aplikacji pod nazwą `filename`, zapisać to, a następnie
oznaczyć zlecenie jako dostarczone. Dla zlecenia, którego pliki nie są jeszcze wszystkie zapisane, powtórzyć.

```swift
// iOS
func store(_ completion: JobCompleted) async throws {
  let dir = URL.documentsDirectory.appending(path: "snap4id/\(completion.jobId)")
  try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
  for artifact in completion.artifacts {
    let target = dir.appending(path: artifact.filename)
    if FileManager.default.fileExists(atPath: target.path) { continue } // idempotent
    let (temp, response) = try await URLSession.shared.download(from: URL(string: artifact.url)!)
    guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw DeliveryError.link }
    try FileManager.default.moveItem(at: temp, to: target)
  }
  try markDelivered(completion.jobId)
}
```

```kotlin
// Android (OkHttp)
fun store(completion: JobCompleted) {
  val dir = File(context.filesDir, "snap4id/${completion.jobId}").apply { mkdirs() }
  for (artifact in completion.artifacts) {
    val target = File(dir, artifact.filename)
    if (target.exists()) continue // idempotent
    http.newCall(Request.Builder().url(artifact.url).build()).execute().use { response ->
      check(response.isSuccessful) { "download failed: ${response.code}" }
      response.body!!.byteStream().use { input -> target.outputStream().use { input.copyTo(it) } }
    }
  }
  markDelivered(completion.jobId)
}
```

Obrazy można pokazać we własnym widoku; zapisać w bibliotece zdjęć (iOS `PHPhotoLibrary`, Android `MediaStore`) lub
udostępnić (`UIActivityViewController`, `Intent.ACTION_SEND` z URI z `FileProvider`). Gdy strona wyśle
`artifact.save` / `artifact.share`, należy zrobić to samo dla danego `code` ([ekran końcowy](/pl/customize/done-screen/)).

## W backendzie: Partner API i webhook

- Webhook `job.paid`: `{ event_id, type, job_id, payment_ref, order_code, paid_at }`, bez plików. Należy go
  zweryfikować, a następnie odczytać zlecenie ([webhooki](/pl/set-up-payments/webhooks/)).
- `GET /api/v1/partner/jobs/{jobId}` (`snap4id.getJob(jobId)`): gdy `paid` ma wartość `true`, `artifacts` zawiera
  każdy plik jako `{ code, title, mime_type, filename, url, expires_at }`, w tej samej kolejności co w aplikacji.
  Linki są własnymi podpisanymi adresami pobierania zlecenia (takie same przy każdym wywołaniu, tego samego rodzaju co
  w aplikacji), ważnymi do `expires_at`.

```ts
const job = await snap4id.getJob(jobId);
if (job.paid) for (const file of job.artifacts ?? []) await copyToStorage(file.url, file.filename);
```

Nazwy plików w backendzie zawierają kod zamówienia, np. `snap4id-7K3M9Q-<code>.jpg`, więc nie kolidują między
zleceniami w jednym zasobniku.

## Gdy coś pójdzie nie tak

| Sytuacja | Co zrobić |
| --- | --- |
| pobieranie się nie udaje (sieć) | zachować to, co zapisane, i ponowić resztę; pomocnik komponentu tak robi i zgłasza błąd, więc `onCompleted` uruchomi się ponownie |
| link odpowiada `403` / `410` przed `expiresAt` | otworzyć ponownie zlecenie (`/embed/{partnerId}/job/{jobId}`), aby otrzymać świeże `job.completed`; komponent robi to sam |
| pliki niegotowe 30 s po płatności | strona wysyła `artifacts_unavailable` (niekrytyczny) i czeka dalej; nic nie trzeba robić |
| aplikację przerwano przed zapisem | kolejne uruchomienie dostarczy pliki ponownie (odzyskiwanie) |
| minęło ponad 30 dni | zlecenie i pliki zostały usunięte; nie da się ich odzyskać, dlatego pliki należy zapisywać od razu |

:::tip[Następny krok]
[Dostarczanie i odzyskiwanie](/pl/how-it-works/delivery-and-recovery/): gwarancje szczegółowo, scenariusz po scenariuszu.
:::
