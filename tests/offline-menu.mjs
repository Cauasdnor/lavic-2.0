// The wide layout and frozen earlier demos expose secondary routes directly.
export async function openSecondaryRoutes(page) {
  const closed = page.locator('.secondary-routes:not([open]) > summary');
  if(await closed.count()) await closed.press('Enter');
}
