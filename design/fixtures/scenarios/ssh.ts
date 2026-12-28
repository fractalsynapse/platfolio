export const stages:Record<string,[string,string,string,string?,string?]>={
  install:['Install the public key','Studio node 01 · studio-node-01.example','Only the public half is available to copy. The private credential stays in Vault.','key-verified','Verify access'],
  generate:['Create a Vault-backed SSH key','Use a new credential for Studio node 01.','The existing key remains available until verification succeeds.','install','Create key'],
  import:['Import a private key','Studio node 01 · Select the offline example.','No real key material is required.','install','Use example key'],
  retire:['Retire the previous key','Studio node 01 accepted the replacement credential.','The new credential stays active when you retire the previous one.','key-verified','Retire previous key'],
  rotate:['Rotate the SSH key','Keep the current credential until the replacement is verified.','Studio node 01 · Current key verified','generate','Prepare replacement'],
  'key-verified':['SSH access verified','Studio node 01 · studio-node-01.example','The host accepted the current public key.','rotate','Review rotation'],
  placement:['Server access and placement','Choose the access credential for Studio node 01.','Placement requires a verified host credential.','generate','Create SSH key'],
  expired:['Setup code expired','Studio node 01 has not joined the team.','The old code can no longer be used.','installer','Reset setup code'],
  installer:['Install the server runner','Fractal Synapse · Studio node 01','Team setup code · EXAMPLE-ONLY · Local simulation','key-verified','Simulate registration'],
};
