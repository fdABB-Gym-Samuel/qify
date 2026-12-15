{ lib, buildNpmPackage, nodejs_24 }:

buildNpmPackage {
  pname = "qify";
  version = "0.0.1";

  src = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [
      ../package.json
      ../package-lock.json
      ../.npmrc
      ../tsconfig.json
      ../vite.config.ts
      ../src
      ../static
      ../scripts
    ];
  };

  nodejs = nodejs_24;
  npmDepsHash = "sha256-6+7+qb6k5xEuFvukevsgtqdfuA+l8cabLKFW0A/CAoo=";

  npmBuildScript = "build";

  # adapter-node bundles what it needs; production node_modules are installed alongside.
  installPhase = ''
    runHook preInstall
    npm prune --omit=dev --no-audit --no-fund
    mkdir -p $out/lib/qify $out/bin
    cp -r build package.json $out/lib/qify/
    cp -r node_modules $out/lib/qify/node_modules
    cat > $out/bin/qify <<SH
    #!/bin/sh
    exec ${nodejs_24}/bin/node $out/lib/qify/build
    SH
    chmod +x $out/bin/qify
    runHook postInstall
  '';

  meta = {
    description = "Qify: a fair shared Spotify queue";
    mainProgram = "qify";
  };
}
