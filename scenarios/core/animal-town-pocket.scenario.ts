import { scenario } from '@/scenario';

// Compact living diorama. Keep the engine grid intact for save compatibility.
export default scenario({
  name: 'animal-town-pocket',
  seed: 1984,
  terrain(t) { t.disc(24, 24, 8, 1); },
  build(b) {
    b.house(21, 21, { w: 2, d: 2, color: 2 });
    b.house(26, 21, { w: 2, d: 2, color: 4 });
    b.house(20, 24, { color: 1 });
    b.house(27, 24, { color: 3 });
    b.house(21, 27, { color: 5 });
    b.house(26, 27, { color: 6 });
    b.plaza(23, 23, 25, 26);
    b.path(21, 23, 27, 23);
    b.path(21, 26, 27, 26);
    b.path(22, 24, 22, 25);
    b.path(26, 24, 26, 25);
    b.put('tree', 20, 20);
    b.put('tree', 28, 20);
    b.put('tree', 20, 28);
    b.put('tree', 28, 28);
  },
  cameras: [{ yaw: 35, pitch: 32, zoom: 4.5, target: [24, 1, 24] }],
  about: 'A compact animal neighbourhood with two larger landmark building placeholders and four cottages.',
});
