const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { target, environmentError } = require("../../tdd/support/context.cjs");
const cache = new Map();
function frontend(relative) {
  const binding = target(),
    filename = path.resolve(binding.root, "apps/web/src", relative);
  const allowed = path.join(binding.root, "apps/web/src") + path.sep;
  if (!filename.startsWith(allowed))
    throw new Error("Frontend test target outside source tree");
  if (cache.has(filename)) return cache.get(filename);
  if (!fs.existsSync(filename))
    throw environmentError("缺少前端目标文件：" + relative);
  let ts;
  try {
    ts = binding.dependency("typescript");
  } catch {
    throw environmentError("目标工程需要 TypeScript 依赖");
  }
  const compiled = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: filename,
    reportDiagnostics: true,
  });
  if (
    compiled.diagnostics?.some(
      (d) => d.category === ts.DiagnosticCategory.Error,
    )
  )
    throw environmentError("目标前端文件无法转译：" + relative);
  const instance = new Module(filename, module);
  instance.filename = filename;
  instance.paths = Module._nodeModulePaths(path.dirname(filename));
  instance._compile(compiled.outputText, filename);
  cache.set(filename, instance.exports);
  return instance.exports;
}
module.exports = { frontend };
