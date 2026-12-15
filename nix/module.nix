self:
{ config, lib, pkgs, ... }:
let
  cfg = config.services.qify;
  # Host part of the origin (a stray path is rejected by an assertion below).
  host = builtins.head (
    lib.splitString "/" (lib.removePrefix "https://" (lib.removePrefix "http://" cfg.origin))
  );
in
{
  options.services.qify = {
    enable = lib.mkEnableOption "Qify, a fair shared Spotify queue";

    package = lib.mkOption {
      type = lib.types.package;
      default = self.packages.${pkgs.stdenv.hostPlatform.system}.default;
      defaultText = lib.literalExpression "qify.packages.\${system}.default";
      description = "The Qify package to run.";
    };

    port = lib.mkOption {
      type = lib.types.port;
      default = 3000;
      description = "Local port the Node server listens on (bound to 127.0.0.1).";
    };

    origin = lib.mkOption {
      type = lib.types.str;
      example = "https://qify.example.com";
      description = "Public origin of the app. The Spotify redirect URI is this plus /auth/callback.";
    };

    market = lib.mkOption {
      type = lib.types.str;
      default = "US";
      description = "Spotify market (ISO 3166-1 alpha-2 country code) used for catalog searches.";
    };

    environmentFile = lib.mkOption {
      # A string, not a path: a Nix path literal would be copied into the world-readable store.
      type = lib.types.pathWith { absolute = true; inStore = false; };
      example = "/run/secrets/qify.env";
      description = ''
        Absolute path, outside the Nix store, of a file with SPOTIFY_CLIENT_ID,
        SPOTIFY_CLIENT_SECRET and SESSION_SECRET as KEY=value lines (e.g. from
        sops-nix or agenix). Give it as a string, not a Nix path literal.
      '';
    };

    nginx.enable = lib.mkOption {
      type = lib.types.bool;
      default = true;
      description = "Serve Qify through an nginx virtualHost for the origin's host, with ACME and forced SSL.";
    };
  };

  config = lib.mkIf cfg.enable {
    assertions = [
      {
        assertion = builtins.match "https?://[^/]+" cfg.origin != null;
        message = "services.qify.origin must be scheme://host[:port] with no path or trailing slash, e.g. https://qify.example.com (got ${cfg.origin}).";
      }
      {
        assertion = cfg.nginx.enable -> lib.hasPrefix "https://" cfg.origin;
        message = "services.qify.origin must start with https:// when services.qify.nginx.enable is set (nginx forces SSL).";
      }
    ];

    systemd.services.qify = {
      description = "Qify";
      wantedBy = [ "multi-user.target" ];
      after = [ "network.target" ];
      environment = {
        NODE_ENV = "production";
        DATABASE_PATH = "/var/lib/qify/qify.db";
        PORT = toString cfg.port;
        ORIGIN = cfg.origin;
        HOST = "127.0.0.1";
        SPOTIFY_MARKET = cfg.market;
      };
      serviceConfig = {
        ExecStart = lib.getExe cfg.package;
        EnvironmentFile = cfg.environmentFile;
        DynamicUser = true;
        StateDirectory = "qify";
        ProtectSystem = "strict";
        ProtectHome = true;
        PrivateTmp = true;
        NoNewPrivileges = true;
        RestrictAddressFamilies = "AF_INET AF_INET6 AF_UNIX";
        Restart = "on-failure";
      };
    };

    services.nginx = lib.mkIf cfg.nginx.enable {
      enable = true;
      virtualHosts.${host} = {
        enableACME = true;
        forceSSL = true;
        locations."/" = {
          proxyPass = "http://127.0.0.1:${toString cfg.port}";
          proxyWebsockets = true;
        };
        # Server-sent events: no buffering, long-lived connections.
        locations."~ ^/r/[^/]+/events$" = {
          proxyPass = "http://127.0.0.1:${toString cfg.port}";
          extraConfig = ''
            proxy_buffering off;
            proxy_cache off;
            proxy_read_timeout 1h;
            proxy_http_version 1.1;
            proxy_set_header Connection "";
          '';
        };
      };
    };
  };
}
