{
  description = "Moodle solver";
  inputs = {
    nixpkgs.url = "https://channels.nixos.org/nixpkgs-unstable/nixexprs.tar.zst";
  };
  outputs = {self, nixpkgs, ...}@inputs: 
    let 
      system = "x86_64-linux";
      pkgs = import nixpkgs { inherit system; };
    in {
      devShells.${system}.default = pkgs.mkShell {
        buildInputs = with pkgs; [
          nodejs
        ];
        shellHook = ''
          echo "[NIX] Moodle solver shell!"
        '';
      };
    };
}
