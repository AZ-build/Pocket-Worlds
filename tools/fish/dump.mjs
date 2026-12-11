const { SPECIES } = await import('../../src/worlds/aquarium/fish/species.js');
const out = {};
for (const [k, s] of Object.entries(SPECIES)) out[k] = { id: s.id, profile: s.profile, belly: s.belly ?? 1, eye: s.eye, fins: s.fins, gill: s.gill };
process.stdout.write(JSON.stringify(out));
