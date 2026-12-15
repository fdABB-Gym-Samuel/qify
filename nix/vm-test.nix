self:
{ pkgs, ... }:
pkgs.testers.nixosTest {
  name = "qify";
  nodes.machine = { pkgs, ... }: {
    imports = [ self.nixosModules.default ];
    # Stands in for a sops-nix/agenix secret; the module takes a path string outside the store.
    environment.etc."qify.env".text = ''
      SPOTIFY_CLIENT_ID=dummy-client-id
      SPOTIFY_CLIENT_SECRET=dummy-client-secret
      SESSION_SECRET=dummy-session-secret-dummy-session-secret
    '';
    services.qify = {
      enable = true;
      origin = "http://localhost:3000";
      nginx.enable = false;
      environmentFile = "/etc/qify.env";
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
