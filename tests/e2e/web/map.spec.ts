import { expect, test, type Page } from '@playwright/test';

test.use({ timezoneId: 'Europe/Rome' });

async function createTrip(page: Page, place: string) {
  await page.goto('/');
  await page.getByPlaceholder('Rome').fill(place);
  await page.getByText('Create Trip', { exact: true }).click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();
}

async function addStop(page: Page, name: string, location?: string) {
  await page.getByTestId('add-stop-fab').click();
  await page.getByTestId('place-name-input').fill(name);
  if (location) await page.getByTestId('location-input').fill(location);
  await page.getByTestId('save-button').click();
  await expect(page.getByTestId('timeline-place').filter({ hasText: name })).toBeVisible();
}

async function openMap(page: Page) {
  await page.getByRole('tab', { name: 'Map' }).click();
  await expect(page.getByTestId('trip-map')).toBeVisible();
  await expect(page.getByTestId('trip-map-canvas')).toBeVisible();
}

async function centerOf(page: Page) {
  const canvas = page.getByTestId('trip-map-canvas');
  const latitude = Number(await canvas.getAttribute('data-latitude'));
  const longitude = Number(await canvas.getAttribute('data-longitude'));
  return { latitude, longitude };
}

test('renders a Leaflet map centered on Rome and opens a stop from a pin', async ({ page }) => {
  await createTrip(page, 'Rome');
  await addStop(page, 'Colosseum', '41.89021, 12.492231');
  await openMap(page);

  await expect(page.getByTestId('map-region-label')).toHaveText('Rome');
  await expect(page.getByTestId('trip-map-canvas')).toHaveAttribute(
    'aria-label',
    'Map centered on Rome',
  );
  const center = await centerOf(page);
  expect(center.latitude).toBeCloseTo(41.9028, 2);
  expect(center.longitude).toBeCloseTo(12.4964, 2);

  await expect(page.getByTestId('map-pin-list')).toContainText('Colosseum');
  const marker = page.getByTestId('map-marker');
  await expect(marker).toHaveCount(1);
  await expect(marker).toHaveAttribute('data-color', '#8839ef');
  await expect(marker).toHaveAttribute('data-icon', 'star');
  await expect(marker).toHaveAttribute('data-status', 'planned');
  await expect(marker).toHaveCSS('background-color', 'rgb(136, 57, 239)');
  expect(Number(await marker.getAttribute('data-latitude'))).toBeCloseTo(41.89021, 4);
  expect(Number(await marker.getAttribute('data-longitude'))).toBeCloseTo(12.492231, 4);
  await expect(page.getByTestId('map-next-stop')).toContainText('Colosseum');

  await page.getByTestId('trip-map-canvas').evaluate((node) => {
    (node as HTMLElement & { __andiaPan?: (x: number, y: number) => void }).__andiaPan?.(320, 40);
  });
  await expect
    .poll(async () => (await centerOf(page)).longitude, { timeout: 5000 })
    .not.toBeCloseTo(12.4964, 2);

  await page.getByTestId('map-recenter').click();
  await expect
    .poll(async () => (await centerOf(page)).latitude, { timeout: 5000 })
    .toBeCloseTo(41.89021, 2);
  await expect
    .poll(async () => (await centerOf(page)).longitude, { timeout: 5000 })
    .toBeCloseTo(12.492231, 2);

  await marker.click();
  await expect(page.getByTestId('place-title')).toHaveText('Colosseum');
});

test('centers the map on Naples', async ({ page }) => {
  await createTrip(page, 'Naples');
  await openMap(page);

  await expect(page.getByTestId('map-region-label')).toHaveText('Naples');
  const center = await centerOf(page);
  expect(center.latitude).toBeCloseTo(40.8518, 2);
  expect(center.longitude).toBeCloseTo(14.2681, 2);
});

test('frames Rome and Naples together when the trip includes both', async ({ page }) => {
  await createTrip(page, 'Rome');
  await page.getByTestId('edit-trip-button').click();
  await page.getByTestId('trip-destination-input').fill('Naples');
  await page.getByTestId('save-trip-button').click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();

  await openMap(page);
  await expect(page.getByTestId('map-region-label')).toHaveText('Rome & Naples');
  const center = await centerOf(page);
  expect(center.latitude).toBeGreaterThan(40.8518);
  expect(center.latitude).toBeLessThan(41.9028);
  expect(center.longitude).toBeGreaterThan(12.4964);
  expect(center.longitude).toBeLessThan(14.2681);
});

test('keeps pins and the stop list when map tiles fail', async ({ page }) => {
  await page.route('**/tile.openstreetmap.org/**', (route) => route.abort());
  await createTrip(page, 'Rome');
  await addStop(page, 'Colosseum', '41.89021, 12.492231');
  await openMap(page);

  await expect(page.getByTestId('map-tiles-offline')).toBeVisible();
  await expect(page.getByTestId('map-tiles-offline')).toContainText('stops are still listed');
  await expect(page.getByTestId('map-pin-list')).toContainText('Colosseum');
  await expect(page.getByTestId('map-marker')).toHaveCount(1);
  await expect(page.getByTestId('map-region-label')).toHaveText('Rome');

  await page.getByTestId('map-pin').filter({ hasText: 'Colosseum' }).click();
  await expect(page.getByTestId('place-title')).toHaveText('Colosseum');
});

const CATEGORY_STOPS = [
  {
    name: 'Colosseum',
    category: 'attraction',
    color: '#8839ef',
    icon: 'star',
    location: '41.890210, 12.492231',
  },
  {
    name: 'Hotel Roma',
    category: 'hostel',
    color: '#1e66f5',
    icon: 'hotel',
    location: '41.906500, 12.479500',
  },
  {
    name: 'Trattoria',
    category: 'food',
    color: '#fe640b',
    icon: 'restaurant',
    location: '41.898611, 12.476872',
  },
  {
    name: 'Termini',
    category: 'transit',
    color: '#179299',
    icon: 'tram',
    location: '41.901000, 12.501500',
  },
  {
    name: 'Viewpoint',
    category: 'photo-spot',
    color: '#ea76cb',
    icon: 'photo-camera',
    location: '41.888900, 12.483200',
  },
  {
    name: 'Gelato tip',
    category: 'tip',
    color: '#df8e1d',
    icon: 'lightbulb',
    location: '41.895500, 12.470100',
  },
] as const;

function markerNamed(page: Page, title: string) {
  return page.locator(`[data-testid="map-marker"][data-title="${title}"]`);
}

async function addMappedStop(
  page: Page,
  name: string,
  options: { location?: string; category?: string; time?: string; date?: string } = {},
) {
  await page.getByTestId('add-stop-fab').click();
  await page.getByTestId('place-name-input').fill(name);
  if (options.category) await page.getByTestId(`category-${options.category}`).click();
  if (options.date) await page.getByTestId('date-input').fill(options.date);
  if (options.time) await page.getByTestId('start-time-input').fill(options.time);
  if (options.location) await page.getByTestId('location-input').fill(options.location);
  await page.getByTestId('save-button').click();
  await expect(page.getByTestId('timeline-place').filter({ hasText: name })).toBeVisible();
}

test('colors every coordinated stop by its category and opens that place', async ({ page }) => {
  await createTrip(page, 'Rome');
  for (const stop of CATEGORY_STOPS) {
    await addMappedStop(page, stop.name, { location: stop.location, category: stop.category });
  }
  await addStop(page, 'Packing list');
  await openMap(page);

  await expect(page.getByTestId('map-marker')).toHaveCount(CATEGORY_STOPS.length);
  await expect(page.getByTestId('map-pin-list')).toContainText('Packing list');

  for (const stop of CATEGORY_STOPS) {
    const marker = markerNamed(page, stop.name);
    await expect(marker).toHaveCount(1);
    await expect(marker).toHaveAttribute('data-color', stop.color);
    await expect(marker).toHaveAttribute('data-icon', stop.icon);
    await expect(marker).toHaveCSS('background-color', rgb(stop.color));
    await expect(marker.locator('svg')).toHaveAttribute('data-icon', stop.icon);
  }

  const nextBox = await markerNamed(page, 'Colosseum').boundingBox();
  const laterBox = await markerNamed(page, 'Hotel Roma').boundingBox();
  expect(nextBox && laterBox && nextBox.width > laterBox.width).toBe(true);

  await markerNamed(page, 'Gelato tip').click();
  await expect(page.getByTestId('place-title')).toHaveText('Gelato tip');
});

test('styles visited, skipped, and the next stop as different pins', async ({ page }) => {
  await createTrip(page, 'Rome');
  await addMappedStop(page, 'Colosseum', { location: '41.890210, 12.492231', time: '0900' });
  await addMappedStop(page, 'Forum', {
    location: '41.892500, 12.485300',
    category: 'photo-spot',
    time: '1200',
  });
  await addMappedStop(page, 'Trattoria', {
    location: '41.898611, 12.476872',
    category: 'food',
    time: '1500',
  });

  await openMap(page);
  await expect(markerNamed(page, 'Colosseum')).toHaveAttribute('data-emphasized', 'true');
  await expect(markerNamed(page, 'Colosseum')).toHaveAttribute('data-status', 'planned');
  await expect(markerNamed(page, 'Forum')).toHaveAttribute('data-emphasized', 'false');
  await expect(markerNamed(page, 'Trattoria')).toHaveAttribute('data-color', '#fe640b');

  await page.getByRole('tab', { name: 'Timeline' }).click();
  await page
    .getByTestId('timeline-stop')
    .filter({ hasText: 'Colosseum' })
    .getByTestId('mark-visited')
    .click();
  await page
    .getByTestId('timeline-stop')
    .filter({ hasText: 'Forum' })
    .getByTestId('mark-skipped')
    .click();

  await openMap(page);
  const visited = markerNamed(page, 'Colosseum');
  const skipped = markerNamed(page, 'Forum');
  const next = markerNamed(page, 'Trattoria');

  await expect(visited).toHaveAttribute('data-status', 'visited');
  await expect(visited).toHaveAttribute('data-emphasized', 'false');
  await expect(visited).toHaveAttribute('data-icon', 'star');
  await expect(visited).toHaveAttribute('data-color', '#8839ef');
  await expect(visited.getByTestId('map-marker-badge')).toBeVisible();

  await expect(skipped).toHaveAttribute('data-status', 'skipped');
  await expect(skipped).toHaveAttribute('data-icon', 'photo-camera');
  await expect(skipped).toHaveAttribute('data-color', '#ea76cb');
  await expect(skipped.getByTestId('map-marker-slash')).toBeVisible();
  await expect(skipped).toHaveCSS('opacity', '0.5');
  await expect(page.getByTestId('map-pin-title').filter({ hasText: 'Forum' })).toHaveCSS(
    'text-decoration-line',
    'line-through',
  );

  await expect(next).toHaveAttribute('data-emphasized', 'true');
  await expect(next).toHaveAttribute('data-status', 'planned');
  await expect(next).toHaveAttribute('data-color', '#fe640b');
  await expect(next).toHaveCSS('background-color', 'rgb(254, 100, 11)');

  await next.click();
  await expect(page.getByTestId('place-title')).toHaveText('Trattoria');
});

test('floating next-stop card centers on the stop, opens details, and recenter fits the day route', async ({
  page,
}) => {
  await createTrip(page, 'Rome');
  await addMappedStop(page, 'Colosseum', {
    location: '41.890210, 12.492231',
    category: 'attraction',
    time: '0900',
  });
  await addMappedStop(page, 'Trattoria', {
    location: '41.906500, 12.470100',
    category: 'food',
    time: '1300',
  });

  await openMap(page);

  const card = page.getByTestId('map-next-stop');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Colosseum');
  await expect(card).toContainText('09:00');
  await expect(card).toContainText('Attraction');

  await page.getByTestId('trip-map-canvas').evaluate((node) => {
    (node as HTMLElement & { __andiaPan?: (x: number, y: number) => void }).__andiaPan?.(360, 80);
  });
  await expect
    .poll(async () => (await centerOf(page)).longitude, { timeout: 5000 })
    .not.toBeCloseTo(12.492231, 2);

  await page.getByTestId('map-next-stop-focus').click();
  await expect(page.getByTestId('place-title')).toHaveCount(0);
  await expect
    .poll(async () => (await centerOf(page)).latitude, { timeout: 5000 })
    .toBeCloseTo(41.89021, 3);
  await expect
    .poll(async () => (await centerOf(page)).longitude, { timeout: 5000 })
    .toBeCloseTo(12.492231, 3);

  await page.getByTestId('map-recenter').click();
  const routeMidLat = (41.89021 + 41.9065) / 2;
  const routeMidLng = (12.492231 + 12.4701) / 2;
  await expect
    .poll(async () => (await centerOf(page)).latitude, { timeout: 5000 })
    .toBeCloseTo(routeMidLat, 3);
  await expect
    .poll(async () => (await centerOf(page)).longitude, { timeout: 5000 })
    .toBeCloseTo(routeMidLng, 3);

  await page.getByTestId('map-next-stop-details').click();
  await expect(page.getByTestId('place-title')).toHaveText('Colosseum');
});

test('handles unpinned next stops and shows an all-done card when all stops are completed', async ({
  page,
}) => {
  await createTrip(page, 'Rome');
  await addMappedStop(page, 'Packing list', { category: 'tip', time: '0800' });

  await openMap(page);

  const card = page.getByTestId('map-next-stop');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Packing list');
  await expect(card).toContainText('08:00');
  await expect(card).toContainText('Tip / Note');
  await expect(page.getByTestId('map-next-stop-no-coords')).toBeVisible();
  await expect(page.getByTestId('map-next-stop-focus')).toBeDisabled();

  await page.getByTestId('trip-map-canvas').evaluate((node) => {
    (node as HTMLElement & { __andiaPan?: (x: number, y: number) => void }).__andiaPan?.(320, 40);
  });
  await expect
    .poll(async () => (await centerOf(page)).longitude, { timeout: 5000 })
    .not.toBeCloseTo(12.4964, 2);

  await page.getByTestId('map-recenter').click();
  await expect
    .poll(async () => (await centerOf(page)).latitude, { timeout: 5000 })
    .toBeCloseTo(41.9028, 2);
  await expect
    .poll(async () => (await centerOf(page)).longitude, { timeout: 5000 })
    .toBeCloseTo(12.4964, 2);

  await page.getByTestId('map-next-stop-details').click();
  const placeScreen = page.getByTestId('place-screen');
  await expect(placeScreen.getByTestId('place-title')).toHaveText('Packing list');
  await placeScreen.getByTestId('mark-visited').click();
  await page.getByTestId('place-back-button').click();

  await expect(page.getByTestId('map-next-stop')).toHaveCount(0);
  await expect(page.getByTestId('map-all-done')).toBeVisible();
  await expect(page.getByTestId('map-all-done')).toContainText('All stops wrapped up');
  await expect(page.getByTestId('map-all-done')).toContainText('1 visited');
});

function rgb(hex: string) {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255})`;
}

test('keeps the map and next-stop card full width on a phone-sized screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createTrip(page, 'Rome');
  await addStop(page, 'Colosseum', '41.89021, 12.492231');
  await openMap(page);

  const canvasBox = await page.getByTestId('trip-map-canvas').boundingBox();
  expect(canvasBox?.width ?? 0).toBeGreaterThan(200);
  await expect(page.getByTestId('map-next-stop')).toBeInViewport();
  await expect(page.getByTestId('map-next-stop-details')).toBeInViewport();
  await expect(page.getByTestId('map-pin-list')).toContainText('Colosseum');
});

async function createMultiDayTrip(
  page: Page,
  {
    place,
    extraDestination,
    today,
    start,
    end,
  }: {
    place: string;
    extraDestination?: string;
    today: string;
    start: string;
    end: string;
  },
) {
  await page.clock.install({ time: new Date(`${today}T10:00:00+02:00`) });
  await page.clock.resume();
  await createTrip(page, place);

  await page.getByTestId('edit-trip-button').click();
  if (extraDestination) {
    await page.getByTestId('trip-destination-input').fill(extraDestination);
    await page.getByTestId('add-destination-button').click();
  }
  await page.getByTestId('trip-dates-field').click();
  await page.getByTestId(`calendar-day-${start}`).click();
  await page.getByTestId(`calendar-day-${end}`).click();
  await page.getByTestId('calendar-done').click();
  await page.getByTestId('save-trip-button').click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();
}

test('defaults to today during a multi-day trip and filters by day and category with auto-zoom', async ({
  page,
}) => {
  await createMultiDayTrip(page, {
    place: 'Rome',
    extraDestination: 'Naples',
    today: '2027-04-11',
    start: '2027-04-10',
    end: '2027-04-12',
  });

  await addMappedStop(page, 'Colosseum', {
    date: '2027-04-10',
    category: 'attraction',
    location: '41.890210, 12.492231',
    time: '0900',
  });
  await addMappedStop(page, 'Trattoria', {
    date: '2027-04-10',
    category: 'food',
    location: '41.898611, 12.476872',
    time: '1300',
  });
  await addMappedStop(page, 'Piazza del Plebiscito', {
    date: '2027-04-11',
    category: 'attraction',
    location: '40.835800, 14.248600',
    time: '1000',
  });
  await addMappedStop(page, 'Sorbillo', {
    date: '2027-04-11',
    category: 'food',
    location: '40.850500, 14.258100',
    time: '1330',
  });
  await addMappedStop(page, 'Vatican Museums', {
    date: '2027-04-12',
    category: 'attraction',
    location: '41.906500, 12.453600',
    time: '1100',
  });

  await openMap(page);

  // Today (Day 2) is highlighted and selected by default during the trip.
  const todayChip = page.getByTestId('map-filter-day-2');
  await expect(todayChip).toContainText('Today');
  await expect(todayChip.getByTestId('map-filter-today-dot')).toBeVisible();
  await expect(page.getByTestId('map-marker')).toHaveCount(2);
  await expect(markerNamed(page, 'Piazza del Plebiscito')).toHaveCount(1);
  await expect(markerNamed(page, 'Sorbillo')).toHaveCount(1);
  await expect(markerNamed(page, 'Colosseum')).toHaveCount(0);

  const day2MidLat = (40.8358 + 40.8505) / 2;
  const day2MidLng = (14.2486 + 14.2581) / 2;
  await expect
    .poll(async () => (await centerOf(page)).latitude, { timeout: 5000 })
    .toBeCloseTo(day2MidLat, 2);
  await expect
    .poll(async () => (await centerOf(page)).longitude, { timeout: 5000 })
    .toBeCloseTo(day2MidLng, 2);

  // Switching to Day 1 shows only Day 1's pins and frames them in Rome.
  await page.getByTestId('map-filter-day-1').click();
  await expect(page.getByTestId('map-marker')).toHaveCount(2);
  await expect(markerNamed(page, 'Colosseum')).toHaveCount(1);
  await expect(markerNamed(page, 'Trattoria')).toHaveCount(1);
  await expect(markerNamed(page, 'Sorbillo')).toHaveCount(0);

  const day1MidLat = (41.89021 + 41.898611) / 2;
  const day1MidLng = (12.492231 + 12.476872) / 2;
  await expect
    .poll(async () => (await centerOf(page)).latitude, { timeout: 5000 })
    .toBeCloseTo(day1MidLat, 2);
  await expect
    .poll(async () => (await centerOf(page)).longitude, { timeout: 5000 })
    .toBeCloseTo(day1MidLng, 2);

  // Combining Day 1 with Food & Drink narrows to Trattoria and frames it.
  await page.getByTestId('map-filter-category-food').click();
  await expect(page.getByTestId('map-marker')).toHaveCount(1);
  await expect(markerNamed(page, 'Trattoria')).toHaveCount(1);
  await expect
    .poll(async () => (await centerOf(page)).latitude, { timeout: 5000 })
    .toBeCloseTo(41.898611, 3);
  await expect
    .poll(async () => (await centerOf(page)).longitude, { timeout: 5000 })
    .toBeCloseTo(12.476872, 3);

  // An empty filter combination shows a helpful empty state with a reset action.
  await page.getByTestId('map-filter-day-3').click();
  await expect(page.getByTestId('map-marker')).toHaveCount(0);
  await expect(page.getByTestId('map-stops-empty')).toContainText(
    'No stops match the active filters.',
  );
  await page.getByTestId('map-clear-filters').click();

  await expect(page.getByTestId('map-marker')).toHaveCount(5);
  await expect(page.getByTestId('map-pin-list')).toContainText('Vatican Museums');
});

test('shows all days by default before a trip starts and filters across days by category', async ({
  page,
}) => {
  await createMultiDayTrip(page, {
    place: 'Rome',
    today: '2027-04-01',
    start: '2027-04-10',
    end: '2027-04-11',
  });

  await addMappedStop(page, 'Colosseum', {
    date: '2027-04-10',
    category: 'attraction',
    location: '41.890210, 12.492231',
  });
  await addMappedStop(page, 'Trattoria', {
    date: '2027-04-11',
    category: 'food',
    location: '41.898611, 12.476872',
  });

  await openMap(page);

  await expect(page.getByTestId('map-filter-today-dot')).toHaveCount(0);
  await expect(page.getByTestId('map-marker')).toHaveCount(2);

  await page.getByTestId('map-filter-category-food').click();
  await expect(page.getByTestId('map-marker')).toHaveCount(1);
  await expect(markerNamed(page, 'Trattoria')).toHaveCount(1);
  await expect
    .poll(async () => (await centerOf(page)).latitude, { timeout: 5000 })
    .toBeCloseTo(41.898611, 3);
});

test('opens a neutral world map with a location hint for an unlocated destination, then frames the first pinned stop', async ({
  page,
}) => {
  await page.route('**/nominatim.openstreetmap.org/**', (route) => route.abort());
  await createTrip(page, 'Lisbon');
  await openMap(page);

  await expect(page.getByTestId('map-region-label')).toHaveText('Lisbon');
  await expect(page.getByTestId('map-location-hint')).toBeVisible();
  const initialCenter = await centerOf(page);
  const initialZoom = Number(await page.getByTestId('trip-map-canvas').getAttribute('data-zoom'));
  expect(initialCenter.latitude).toBeCloseTo(20, 0);
  expect(initialCenter.longitude).toBeCloseTo(0, 0);
  expect(initialZoom).toBeLessThanOrEqual(3);

  await page.getByRole('tab', { name: 'Timeline' }).click();
  await addStop(page, 'Belém Tower', '38.6916, -9.2160');
  await openMap(page);

  await expect(page.getByTestId('map-location-hint')).toHaveCount(0);
  await expect
    .poll(async () => (await centerOf(page)).latitude, { timeout: 5000 })
    .toBeCloseTo(38.6916, 2);
  await expect
    .poll(async () => (await centerOf(page)).longitude, { timeout: 5000 })
    .toBeCloseTo(-9.216, 2);
});
