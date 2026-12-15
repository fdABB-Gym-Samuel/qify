self:
{ pkgs, ... }:
pkgs.testers.nixosTest {
  name = "qify";
  nodes.machine = { pkgs, ... }: {
    imports = [ self.nixosModules.default ];
    services.qify = {
      enable = true;
      origin = "http://localhost:3000";
      nginx.enable = false;
      environmentFile = pkgs.writeText "qify.env" ''
        SPOTIFY_CLIENT_ID=dummy-client-id
        SPOTIFY_CLIENT_SECRET=dummy-client-secret
        SESSION_SECRET=dummy-session-secret-dummy-session-secret
      '';
    };
  };
  testScript = ''
    machine.wait_for_unit("qify")
    machine.wait_for_open_port(3000)
    assert machine.succeed("curl -sf localhost:3000/healthz").strip() == "ok"
    machine.succeed("systemctl restart qify")
    machine.wait_for_unit("qify")
    machine.wait_for_open_port(3000)
    assert machine.succeed("curl -sf localhost:3000/healthz").strip() == "ok"
    machine.succeed("test -s /var/lib/private/qify/qify.db")
  '';
}
