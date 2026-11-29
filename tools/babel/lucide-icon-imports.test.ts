import { transformSync, types } from "@babel/core";
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  iconFiles,
  iconImportsPlugin,
  lucideIconImports,
  readEntry,
  transformCacheKey,
} from "./lucide-icon-imports.ts";

const ENTRY = [
  "export { LucideProvider, useLucideContext } from './context.mjs';",
  "export { default as createLucideIcon } from './createLucideIcon.mjs';",
  "export { default as Check, default as CheckIcon, default as LucideCheck } from './icons/check.mjs';",
  "export { default as Trash2, default as Trash2Icon, default as LucideTrash2 } from './icons/trash-2.mjs';",
].join("\n");

const transform = (code: string) =>
  transformSync(code, {
    babelrc: false,
    configFile: false,
    filename: "screen.tsx",
    parserOpts: { plugins: ["typescript", "jsx"] },
    plugins: [() => iconImportsPlugin(types, iconFiles(ENTRY))],
  })?.code;

test("maps every icon name and alias to its file, and skips non-icon exports", () => {
  assert.deepEqual(
    [...iconFiles(ENTRY)],
    [
      ["Check", "check"],
      ["CheckIcon", "check"],
      ["LucideCheck", "check"],
      ["Trash2", "trash-2"],
      ["Trash2Icon", "trash-2"],
      ["LucideTrash2", "trash-2"],
    ],
  );
});

test("rewrites icon imports to each icon's file and drops the emptied entry import", () => {
  assert.equal(
    transform('import { Check, Trash2 as Bin } from "lucide-react-native";'),
    [
      'import Check from "lucide-react-native/icons/check";',
      'import Bin from "lucide-react-native/icons/trash-2";',
    ].join("\n"),
  );
});

test("keeps type imports and non-icon exports on the entry", () => {
  assert.equal(
    transform(
      'import { CheckIcon, type LucideIcon, createLucideIcon } from "lucide-react-native";',
    ),
    [
      'import CheckIcon from "lucide-react-native/icons/check";',
      'import { type LucideIcon, createLucideIcon } from "lucide-react-native";',
    ].join("\n"),
  );
});

test("rewrites a string-named import", () => {
  assert.equal(
    transform('import { "Check" as Tick } from "lucide-react-native";'),
    'import Tick from "lucide-react-native/icons/check";',
  );
});

test("leaves type-only imports, other packages and icon-free imports alone", () => {
  const untouched = [
    'import type { LucideProps } from "lucide-react-native";',
    'import { Check } from "other-icons";',
    'import * as Lucide from "lucide-react-native";',
    'import { createLucideIcon } from "lucide-react-native";',
  ];

  for (const code of untouched) assert.equal(transform(code), code);
});

test("reads the installed package's entry, which names this app's icons", () => {
  const files = iconFiles(readEntry());

  assert.equal(files.get("ChevronRight"), "chevron-right");
  // Old names alias newer files, so kebab-casing the name would guess wrong.
  assert.equal(files.get("Trash2"), "trash");
  assert.equal(lucideIconImports({ types }).name, "lucide-icon-imports");
});

test("keys cached transforms on this plugin and the installed lucide", () => {
  assert.match(transformCacheKey(), /^[\da-f]{64}$/);
});
