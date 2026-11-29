// Metro doesn't tree-shake, and lucide-react-native's entry re-exports all ~2,000 icons, so one named import bundles
// and evaluates every icon at startup. This rewrites each icon import to the icon's own file.
import type { NodePath, PluginObj, types as BabelTypes } from "@babel/core";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE = "lucide-react-native";

/** Every name the entry exports for an icon (`X`, `XIcon`, `LucideX`, old aliases) → the icon's file name. */
export function iconFiles(entrySource: string): Map<string, string> {
  const files = new Map<string, string>();

  for (const [, names = "", file = ""] of entrySource.matchAll(
    /^export \{ (.+) \} from '\.\/icons\/([\w-]+)\.mjs';$/gm,
  )) {
    for (const [, name = ""] of names.matchAll(/default as (\w+)/g)) files.set(name, file);
  }

  return files;
}

// `exports` hides package.json and the ESM entry, so the package folder is found through `./icons`.
export function readEntry() {
  const icons = createRequire(import.meta.url).resolve(`${PACKAGE}/icons`);
  const packageDir = icons.slice(0, icons.lastIndexOf(`${path.sep}dist${path.sep}`));

  return readFileSync(path.join(packageDir, "dist/esm/lucide-react-native.mjs"), "utf8");
}

// Metro and Jest key cached transforms on babel.config.cjs's text alone, so a new lucide or an edit here must change the key.
export const transformCacheKey = () =>
  createHash("sha256")
    .update(readFileSync(fileURLToPath(import.meta.url)))
    .update(readEntry())
    .digest("hex");

const importedName = (specifier: BabelTypes.ImportSpecifier) =>
  specifier.imported.type === "Identifier" ? specifier.imported.name : specifier.imported.value;

export function iconImportsPlugin(t: typeof BabelTypes, files: Map<string, string>): PluginObj {
  const iconFile = (specifier: BabelTypes.ImportDeclaration["specifiers"][number]) =>
    t.isImportSpecifier(specifier) && specifier.importKind !== "type"
      ? files.get(importedName(specifier))
      : undefined;

  return {
    name: "lucide-icon-imports",
    visitor: {
      ImportDeclaration(declaration: NodePath<BabelTypes.ImportDeclaration>) {
        const { node } = declaration;

        if (node.source.value !== PACKAGE || node.importKind === "type") return;

        const icons = node.specifiers
          .map((specifier) => ({ local: specifier.local.name, file: iconFile(specifier) }))
          .filter((icon): icon is { local: string; file: string } => icon.file !== undefined);

        if (icons.length === 0) return;

        declaration.insertBefore(
          icons.map(({ local, file }) =>
            t.importDeclaration(
              [t.importDefaultSpecifier(t.identifier(local))],
              t.stringLiteral(`${PACKAGE}/icons/${file}`),
            ),
          ),
        );

        const rest = node.specifiers.filter((specifier) => iconFile(specifier) === undefined);

        // An empty import would still load the entry for its side effects.
        if (rest.length === 0) declaration.remove();
        else node.specifiers = rest;
      },
    },
  };
}

/** The plugin babel.config.cjs loads. */
export const lucideIconImports = ({ types }: { types: typeof BabelTypes }) =>
  iconImportsPlugin(types, iconFiles(readEntry()));
