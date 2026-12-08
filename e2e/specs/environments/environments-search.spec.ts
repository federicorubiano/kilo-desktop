import { test } from "../../fixtures/environments.js";
import { environmentsData } from "../../testdata/environments.js";
import { CONDA_ENVIRONMENTS_SECTION } from "../../testdata/settings.js";

const { alpha, mike, zulu } = environmentsData.sortEnvNames;
const { search } = environmentsData;

test.describe("Conda Environments search", () => {
	test.beforeEach(async ({ appShellPage, settingsPage, environmentsPage }) => {
		await appShellPage.verifyShellIsLoaded();
		await appShellPage.openSettings();
		await settingsPage.verifySectionListed(
			CONDA_ENVIRONMENTS_SECTION,
			environmentsData.flagMissingMessage,
		);
		await settingsPage.openSection(CONDA_ENVIRONMENTS_SECTION);
		await environmentsPage.waitForEnvironmentsLoaded();
		await settingsPage.verifySectionOpened(CONDA_ENVIRONMENTS_SECTION);
	});

	test.afterEach(async ({ settingsPage }) => {
		await settingsPage.returnToAppIfOpen();
	});

	test("verify search matches environment names case-insensitively", async ({
		environmentsPage,
	}) => {
		await environmentsPage.searchEnvironments(search.nameQuery);
		await environmentsPage.verifySearchResults([mike]);
	});

	test("verify search matches an environment prefix", async ({ environmentsPage }) => {
		await environmentsPage.searchEnvironments(search.prefixQuery);
		await environmentsPage.verifySearchResults([alpha]);
	});

	test("verify one-letter search lists only matching rows, then narrows to the full name", async ({
		environmentsPage,
	}) => {
		await environmentsPage.searchEnvironments(search.oneLetterQuery);
		await environmentsPage.verifyAllEnvironmentRowsContain(search.oneLetterQuery);
		await environmentsPage.verifyEnvironmentVisibleByName(alpha);
		await environmentsPage.verifyEnvironmentVisibleByName(zulu);

		await environmentsPage.searchEnvironments(search.twoLetterQuery);
		await environmentsPage.verifyAllEnvironmentRowsContain(search.twoLetterQuery);
		await environmentsPage.verifyEnvironmentVisibleByName(mike);

		await environmentsPage.searchEnvironments(search.nameQuery);
		await environmentsPage.verifySearchResults([mike]);
	});

	test("verify the filtered empty state clears the search", async ({ environmentsPage }) => {
		await environmentsPage.searchEnvironments(search.noMatchQuery);
		await environmentsPage.verifySearchEmptyState();
		await environmentsPage.clearSearchWithEmptyStateButton();
		await environmentsPage.verifyEnvironmentListed(environmentsData.seededEnvName);
	});

	test("verify the search field's clear icon resets the filter", async ({ environmentsPage }) => {
		await environmentsPage.searchEnvironments(search.nameQuery);
		await environmentsPage.verifySearchResults([mike]);
		await environmentsPage.clearSearchWithCrossIcon();
		await environmentsPage.verifyEnvironmentListed(environmentsData.seededEnvName);
	});
});
