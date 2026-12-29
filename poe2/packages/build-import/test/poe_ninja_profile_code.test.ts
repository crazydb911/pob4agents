// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import http from "node:http";
import { describe, it } from "node:test";
import { resolvePoe2BuildSource } from "@pob4agents/build-import";
import { AppError, xmlToShareCode } from "@pob4agents/core";
import {
  classifyImportInput,
  isPoeNinjaCharacterUrl,
  parsePoeNinjaCharacterUrl,
} from "../src/build_import/classify.js";

const VALID_POE2_XML = `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
  <Build level="79" className="Duelist" ascendClassName="Knight" mainSocketGroup="1">
    <PlayerStat stat="Life" value="2262"/>
  </Build>
  <Tree activeSpec="1">
    <Spec treeVersion="1_0" classId="3" ascendClassId="2" nodes="1001,1002"/>
  </Tree>
  <Skills activeSkillSet="1">
    <SkillSet id="1">
      <Skill enabled="true"><Gem enabled="true" nameSpec="Summon Squire" level="18" quality="0"/></Skill>
    </SkillSet>
  </Skills>
  <Items activeItemSet="1">
    <Item id="1">Rarity: UNIQUE\nThe Hallowed Monarch\nLavish Crown</Item>
    <ItemSet id="1"><Slot name="Helmet" itemId="1"/></ItemSet>
  </Items>
</PathOfBuilding2>`;

const VALID_POE2_CODE = xmlToShareCode(VALID_POE2_XML);

const SNAPSHOT_VERSIONS_PAYLOAD = JSON.stringify([
  {
    url: "forbiddenrites",
    name: "Forbidden Rites",
    snapshotName: "forbidden-rites",
    overviewType: 0,
  },
]);

async function withLoopbackServer(
  handler: http.RequestListener,
  fn: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  assert.ok(addr !== null && typeof addr === "object");
  try {
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }
}

describe("poe.ninja/poe2 live /pob/raw/profile/code/ import", () => {
  it("parses pob2://poeninja/profile/code/ and /pob/raw/profile/code/ and rejects traversal segments", () => {
    const profileUri =
      "pob2://poeninja/profile/code/crazydb911-7845/conquerorsofwraeclast/%E6%9B%B9%E7%8C%9B%E5%BE%B7%E5%94%B7";
    assert.equal(isPoeNinjaCharacterUrl(profileUri), true);
    assert.equal(classifyImportInput(profileUri).kind, "poe_ninja");
    assert.deepEqual(parsePoeNinjaCharacterUrl(profileUri), {
      routeKind: "profile",
      leagueSlug: "conquerorsofwraeclast",
      account: "crazydb911-7845",
      characterName: "曹猛德唷",
      type: "exp",
    });

    const rawProfileUrl =
      "https://poe.ninja/poe2/pob/raw/profile/code/crazydb911#7845/conquerorsofwraeclast/%E6%9B%B9%E7%8C%9B%E5%BE%B7%E5%94%B7";
    assert.equal(isPoeNinjaCharacterUrl(rawProfileUrl), true);
    assert.deepEqual(parsePoeNinjaCharacterUrl(rawProfileUrl), {
      routeKind: "profile",
      leagueSlug: "conquerorsofwraeclast",
      account: "crazydb911-7845",
      characterName: "曹猛德唷",
      type: "exp",
    });

    for (const unsafeUrl of [
      "pob2://poeninja/profile/code/../conquerorsofwraeclast/Hero",
      "https://poe.ninja/poe2/profile/%2e%2e/conquerorsofwraeclast/character/Hero",
      "https://poe.ninja/poe2/profile/Acc-1234/conquerorsofwraeclast/character/Bad%2FName",
    ]) {
      assert.throws(
        () => parsePoeNinjaCharacterUrl(unsafeUrl),
        (err: unknown) => err instanceof AppError && err.code === "POE2-IMPORT-ERROR",
        unsafeUrl,
      );
    }
  });

  it("imports non-ladder /profile/ URLs, /pob/raw/profile/code/, and pob2://poeninja/profile/code/ directly without snapshot-versions", async () => {
    const seenUrls: string[] = [];
    await withLoopbackServer(
      (req, res) => {
        const reqUrl = req.url ?? "";
        seenUrls.push(reqUrl);
        if (
          reqUrl ===
          "/pob/raw/profile/code/crazydb911-7845/conquerorsofwraeclast/%E6%9B%B9%E7%8C%9B%E5%BE%B7%E5%94%B7"
        ) {
          res.writeHead(200, { "Content-Type": "text/plain" });
          res.end(VALID_POE2_CODE);
          return;
        }
        res.writeHead(404);
        res.end();
      },
      async (baseUrl) => {
        const inputs = [
          "https://poe.ninja/poe2/profile/crazydb911-7845/conquerorsofwraeclast/character/%E6%9B%B9%E7%8C%9B%E5%BE%B7%E5%94%B7",
          "https://poe.ninja/zh-tw/poe2/profile/crazydb911#7845/conquerorsofwraeclast/character/曹猛德唷",
          "https://poe.ninja/poe2/pob/raw/profile/code/crazydb911-7845/conquerorsofwraeclast/%E6%9B%B9%E7%8C%9B%E5%BE%B7%E5%94%B7",
          "pob2://poeninja/profile/code/crazydb911-7845/conquerorsofwraeclast/%E6%9B%B9%E7%8C%9B%E5%BE%B7%E5%94%B7",
        ];
        for (const inputUrl of inputs) {
          const resolved = await resolvePoe2BuildSource(inputUrl, {
            poeNinjaBaseUrl: baseUrl,
            allowLoopbackForTest: true,
          });
          assert.equal(resolved.sourceKind, "poe_ninja_url");
          assert.equal(resolved.code, VALID_POE2_CODE);
          assert.equal(
            resolved.downloadUrl,
            `${baseUrl}/pob/raw/profile/code/crazydb911-7845/conquerorsofwraeclast/%E6%9B%B9%E7%8C%9B%E5%BE%B7%E5%94%B7`,
          );
          assert.ok(
            resolved.warnings.some((w) => w.includes("Squire")),
            "should preserve Knight Squire warning on profile/code import",
          );
        }
        assert.equal(seenUrls.length, inputs.length);
        assert.equal(
          seenUrls.some((u) => u.includes("/api/data/snapshot-versions")),
          false,
          "live /pob/raw/profile/code/ success should skip snapshot-versions",
        );
      },
    );
  });

  it("falls back to /pob/raw/profile/code/ when /builds/ overview 404s without timeMachine, respects timeMachine, and fails fast on 403/offline", async () => {
    const seenUrls: string[] = [];
    await withLoopbackServer(
      (req, res) => {
        const reqUrl = req.url ?? "";
        seenUrls.push(reqUrl);
        if (reqUrl.startsWith("/api/data/snapshot-versions")) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(SNAPSHOT_VERSIONS_PAYLOAD);
          return;
        }
        if (reqUrl === "/pob/raw/profile/code/Acc-1234/forbiddenrites/OffLadderHero") {
          res.writeHead(200, { "Content-Type": "text/plain" });
          res.end(VALID_POE2_CODE);
          return;
        }
        res.writeHead(404);
        res.end();
      },
      async (baseUrl) => {
        const resolved = await resolvePoe2BuildSource(
          "https://poe.ninja/poe2/builds/forbiddenrites/character/Acc-1234/OffLadderHero",
          { poeNinjaBaseUrl: baseUrl, allowLoopbackForTest: true },
        );
        assert.equal(resolved.code, VALID_POE2_CODE);
        assert.equal(
          resolved.downloadUrl,
          `${baseUrl}/pob/raw/profile/code/Acc-1234/forbiddenrites/OffLadderHero`,
        );

        seenUrls.length = 0;
        await assert.rejects(
          () =>
            resolvePoe2BuildSource(
              "https://poe.ninja/poe2/builds/forbiddenrites/character/Acc-1234/OffLadderHero?timemachine=week-1",
              { poeNinjaBaseUrl: baseUrl, allowLoopbackForTest: true },
            ),
          (err: unknown) =>
            err instanceof AppError &&
            err.code === "POE2-IMPORT-ERROR" &&
            err.details?.reason === "poe_ninja_character_not_indexed",
        );
        assert.equal(
          seenUrls.some((u) => u.startsWith("/pob/raw/profile/code/")),
          false,
          "timeMachine query must not fall back to live profile endpoint",
        );
      },
    );

    let overviewHits = 0;
    await withLoopbackServer(
      (req, res) => {
        const reqUrl = req.url ?? "";
        if (reqUrl.startsWith("/pob/raw/profile/code/")) {
          res.writeHead(403, { "Content-Type": "text/html", "cf-mitigated": "challenge" });
          res.end("<html><title>Just a moment...</title></html>");
          return;
        }
        overviewHits += 1;
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end(VALID_POE2_CODE);
      },
      async (baseUrl) => {
        await assert.rejects(
          () =>
            resolvePoe2BuildSource(
              "https://poe.ninja/poe2/profile/Acc-1234/forbiddenrites/character/BlockedHero",
              { poeNinjaBaseUrl: baseUrl, allowLoopbackForTest: true },
            ),
          (err: unknown) =>
            err instanceof AppError &&
            err.code === "POE2-IMPORT-ERROR" &&
            err.details?.reason === "poe_ninja_fetch_blocked" &&
            err.details?.status === 403,
        );
        assert.equal(overviewHits, 0, "403 on profile/code must not fall back to overview");

        let dnsCalls = 0;
        await assert.rejects(
          () =>
            resolvePoe2BuildSource(
              "https://poe.ninja/poe2/profile/Acc-1234/forbiddenrites/character/OfflineHero",
              {
                offline: true,
                resolveHost: async () => {
                  dnsCalls += 1;
                  return ["1.1.1.1"];
                },
              },
            ),
          (err: unknown) => err instanceof AppError && err.code === "POE2-OFFLINE-BLOCKED",
        );
        assert.equal(dnsCalls, 0);
      },
    );
  });
});
