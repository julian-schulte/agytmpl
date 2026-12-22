<?php
declare(strict_types=1);

/**
 * AGY TEMPLATES — Privacy-First Aggregate Telemetry Endpoint
 * Stores strictly anonymous aggregate counters (ZERO IPs, ZERO cookies, ZERO PII).
 */

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('X-Content-Type-Options: nosniff');
header('X-Robots-Tag: noindex, nofollow');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method !== 'GET' && $method !== 'POST') {
    http_response_code(405);
    echo json_encode(['error' => 'Method not allowed']);
    exit;
}

$dataDir = __DIR__ . '/_data';
$dataFile = $dataDir . '/stats.json';

function emptyStore(): array {
    return [
        'updatedAt' => gmdate('c'),
        'totals' => [
            'pageViews' => 0,
            'componentViews' => 0,
            'scriptCopies' => 0,
            'downloads' => 0,
            'openAgy' => 0,
            'collectionCopies' => 0,
        ],
        'daily' => [],
        'byType' => [],
        'items' => [],
        'collections' => [],
    ];
}

function buildPublicSnapshot(array $store): array {
    $today = new DateTimeImmutable('now', new DateTimeZone('UTC'));
    $dailyOut = [];
    for ($i = 13; $i >= 0; $i--) {
        $d = $today->sub(new DateInterval('P' . $i . 'D'))->format('Y-m-d');
        $bucket = $store['daily'][$d] ?? ['views' => 0, 'installs' => 0];
        $dailyOut[] = [
            'date' => $d,
            'views' => (int)($bucket['views'] ?? 0),
            'installs' => (int)($bucket['installs'] ?? 0),
        ];
    }

    $viewed = [];
    $installed = [];
    foreach (($store['items'] ?? []) as $id => $counts) {
        $v = (int)($counts['views'] ?? 0);
        $inst = (int)($counts['copies'] ?? 0) + (int)($counts['downloads'] ?? 0) + (int)($counts['openAgy'] ?? 0);
        if ($v > 0) $viewed[$id] = $v;
        if ($inst > 0) $installed[$id] = $inst;
    }
    arsort($viewed);
    arsort($installed);

    $topViewed = [];
    foreach (array_slice($viewed, 0, 15, true) as $id => $count) {
        $topViewed[] = ['id' => $id, 'count' => $count];
    }
    $topInstalled = [];
    foreach (array_slice($installed, 0, 15, true) as $id => $count) {
        $topInstalled[] = ['id' => $id, 'count' => $count];
    }

    return [
        'live' => true,
        'updatedAt' => (string)($store['updatedAt'] ?? gmdate('c')),
        'totals' => [
            'pageViews' => (int)($store['totals']['pageViews'] ?? 0),
            'componentViews' => (int)($store['totals']['componentViews'] ?? 0),
            'scriptCopies' => (int)($store['totals']['scriptCopies'] ?? 0),
            'downloads' => (int)($store['totals']['downloads'] ?? 0),
            'openAgy' => (int)($store['totals']['openAgy'] ?? 0),
            'collectionCopies' => (int)($store['totals']['collectionCopies'] ?? 0),
        ],
        'daily' => $dailyOut,
        'byType' => $store['byType'] ?? [],
        'topViewed' => $topViewed,
        'topInstalled' => $topInstalled,
        'collections' => $store['collections'] ?? [],
    ];
}

if ($method === 'GET') {
    $store = emptyStore();
    if (is_file($dataFile)) {
        $raw = @file_get_contents($dataFile);
        if ($raw !== false) {
            $decoded = json_decode($raw, true);
            if (is_array($decoded)) {
                $store = array_replace_recursive($store, $decoded);
            }
        }
    }
    echo json_encode(buildPublicSnapshot($store), JSON_UNESCAPED_SLASHES);
    exit;
}

// POST: strict same-origin validation
$secFetchSite = strtolower((string)($_SERVER['HTTP_SEC_FETCH_SITE'] ?? ''));
if ($secFetchSite !== '' && $secFetchSite !== 'same-origin') {
    http_response_code(403);
    echo json_encode(['error' => 'Cross-site request rejected']);
    exit;
}

$host = strtolower((string)($_SERVER['HTTP_HOST'] ?? ''));
$origin = (string)($_SERVER['HTTP_ORIGIN'] ?? '');
$referer = (string)($_SERVER['HTTP_REFERER'] ?? '');
$checkHeader = $origin !== '' ? $origin : $referer;
$expectedHost = strtolower(preg_replace('/:\d+$/', '', $host));
if ($checkHeader === '' || $expectedHost === '') {
    http_response_code(403);
    echo json_encode(['error' => 'Origin header required']);
    exit;
}
$parsedHost = strtolower((string)(parse_url($checkHeader, PHP_URL_HOST) ?? ''));
if ($parsedHost === '' || $parsedHost !== $expectedHost) {
    http_response_code(403);
    echo json_encode(['error' => 'Cross-origin request rejected']);
    exit;
}

$rawBody = file_get_contents('php://input', false, null, 0, 513);
if ($rawBody === false || strlen($rawBody) === 0 || strlen($rawBody) > 512) {
    http_response_code(400);
    echo json_encode(['error' => 'Invalid payload size']);
    exit;
}

$payload = json_decode($rawBody, true);
if (!is_array($payload)) {
    http_response_code(400);
    echo json_encode(['error' => 'Invalid JSON']);
    exit;
}

$allowedEvents = [
    'page_view',
    'component_view',
    'copy_script',
    'download',
    'open_agy',
    'collection_copy',
];
$event = (string)($payload['event'] ?? '');
if (!in_array($event, $allowedEvents, true)) {
    http_response_code(400);
    echo json_encode(['error' => 'Invalid event']);
    exit;
}

$id = isset($payload['id']) && is_string($payload['id']) ? trim($payload['id']) : '';
if ($id !== '' && !preg_match('/^[a-z0-9][a-z0-9\/._-]{0,120}$/i', $id)) {
    http_response_code(400);
    echo json_encode(['error' => 'Invalid id']);
    exit;
}

$allowedTypes = ['skills', 'agents', 'commands', 'settings', 'hooks', 'mcps', 'mods', 'plugins', 'collections'];
$type = isset($payload['type']) && is_string($payload['type']) ? strtolower(trim($payload['type'])) : '';
if ($type !== '' && !in_array($type, $allowedTypes, true)) {
    $type = '';
}

if (!is_dir($dataDir)) {
    @mkdir($dataDir, 0750, true);
}

$fp = @fopen($dataFile, 'c+');
if ($fp === false) {
    http_response_code(500);
    echo json_encode(['error' => 'Storage unavailable']);
    exit;
}

if (!flock($fp, LOCK_EX)) {
    fclose($fp);
    http_response_code(503);
    echo json_encode(['error' => 'Storage busy']);
    exit;
}

$existingRaw = stream_get_contents($fp);
$store = emptyStore();
if (is_string($existingRaw) && trim($existingRaw) !== '') {
    $decoded = json_decode($existingRaw, true);
    if (is_array($decoded)) {
        $store = array_replace_recursive($store, $decoded);
    }
}

$dayKey = gmdate('Y-m-d');
if (!isset($store['daily'][$dayKey]) || !is_array($store['daily'][$dayKey])) {
    $store['daily'][$dayKey] = ['views' => 0, 'installs' => 0];
}

// Prune daily buckets older than 45 days to keep file compact
if (count($store['daily']) > 45) {
    ksort($store['daily']);
    $store['daily'] = array_slice($store['daily'], -45, null, true);
}

$isInstallEvent = in_array($event, ['copy_script', 'download', 'open_agy', 'collection_copy'], true);

switch ($event) {
    case 'page_view':
        $store['totals']['pageViews'] = (int)$store['totals']['pageViews'] + 1;
        $store['daily'][$dayKey]['views'] = (int)$store['daily'][$dayKey]['views'] + 1;
        break;
    case 'component_view':
        $store['totals']['componentViews'] = (int)$store['totals']['componentViews'] + 1;
        $store['daily'][$dayKey]['views'] = (int)$store['daily'][$dayKey]['views'] + 1;
        break;
    case 'copy_script':
        $store['totals']['scriptCopies'] = (int)$store['totals']['scriptCopies'] + 1;
        $store['daily'][$dayKey]['installs'] = (int)$store['daily'][$dayKey]['installs'] + 1;
        break;
    case 'download':
        $store['totals']['downloads'] = (int)$store['totals']['downloads'] + 1;
        $store['daily'][$dayKey]['installs'] = (int)$store['daily'][$dayKey]['installs'] + 1;
        break;
    case 'open_agy':
        $store['totals']['openAgy'] = (int)$store['totals']['openAgy'] + 1;
        $store['daily'][$dayKey]['installs'] = (int)$store['daily'][$dayKey]['installs'] + 1;
        break;
    case 'collection_copy':
        $store['totals']['collectionCopies'] = (int)$store['totals']['collectionCopies'] + 1;
        $store['daily'][$dayKey]['installs'] = (int)$store['daily'][$dayKey]['installs'] + 1;
        break;
}

if ($type !== '') {
    if (!isset($store['byType'][$type]) || !is_array($store['byType'][$type])) {
        $store['byType'][$type] = ['views' => 0, 'installs' => 0];
    }
    if ($event === 'component_view' || $event === 'page_view') {
        $store['byType'][$type]['views'] = (int)$store['byType'][$type]['views'] + 1;
    } elseif ($isInstallEvent) {
        $store['byType'][$type]['installs'] = (int)$store['byType'][$type]['installs'] + 1;
    }
}

if ($event === 'collection_copy' && $id !== '') {
    $store['collections'][$id] = (int)($store['collections'][$id] ?? 0) + 1;
} elseif ($id !== '' && $event !== 'page_view') {
    // Cap tracked item keys at 3000 (entire catalog is ~2200) to prevent unbounded growth
    if (isset($store['items'][$id]) || count($store['items']) < 3000) {
        if (!isset($store['items'][$id]) || !is_array($store['items'][$id])) {
            $store['items'][$id] = ['views' => 0, 'copies' => 0, 'downloads' => 0, 'openAgy' => 0];
        }
        if ($event === 'component_view') {
            $store['items'][$id]['views'] = (int)$store['items'][$id]['views'] + 1;
        } elseif ($event === 'copy_script') {
            $store['items'][$id]['copies'] = (int)$store['items'][$id]['copies'] + 1;
        } elseif ($event === 'download') {
            $store['items'][$id]['downloads'] = (int)$store['items'][$id]['downloads'] + 1;
        } elseif ($event === 'open_agy') {
            $store['items'][$id]['openAgy'] = (int)$store['items'][$id]['openAgy'] + 1;
        }
    }
}

$store['updatedAt'] = gmdate('c');

ftruncate($fp, 0);
rewind($fp);
fwrite($fp, (string)json_encode($store, JSON_UNESCAPED_SLASHES));
fflush($fp);
flock($fp, LOCK_UN);
fclose($fp);

http_response_code(202);
echo json_encode(['ok' => true]);
