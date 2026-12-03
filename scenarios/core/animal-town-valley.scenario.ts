import { scenario } from '@/scenario';

// An asymmetric river-valley neighbourhood; original engine grid stays intact.
export default scenario({
  name: 'animal-town-valley',
  seed: 1984,
  terrain(t) {
    t.disc(22, 23, 9, 1).disc(27, 26, 6, 1).disc(19, 19, 5, 1);
    t.water(30, 28, 34, 34);
  },
  build(b) {
    // Two landmark placeholders on different sides of the winding main street.
    b.house(20, 23, { w: 2, d: 2, color: 2 });
    b.house(26, 25, { w: 2, d: 1, color: 4 });
    // Creative quarter uphill, smaller cottages tucked behind the main street.
    b.house(19, 18, { w: 2, d: 1, color: 3 });
    b.house(23, 19, { w: 2, d: 1, color: 5 });
    b.house(17, 21, { color: 1 });
    b.house(18, 26, { color: 6 });
    b.house(23, 28, { color: 0 });
    b.path([19, 19], [21, 19], [21, 21], [23, 21], [23, 24], [25, 24], [25, 27], [27, 27]);
    b.path(18, 21, 20, 21);
    b.path(19, 25, 23, 25);
    b.path(19, 26, 19, 27);
    b.path(23, 27, 25, 27);
    b.plaza(24, 22, 25, 23);
    b.garden(27, 28, 28, 29);
    b.put('tree', 17, 18);
    b.put('tree', 24, 17);
    b.put('tree', 16, 24);
    b.put('tree', 20, 29);
    b.put('tree', 29, 24);
  },
  cameras: [{ yaw: 25, pitch: 34, zoom: 3.8, target: [23, 1, 24] }],
  about: 'Organic neighbourhood layout study: staggered buildings, winding street, pocket plaza and waterfront garden. Brand buildings are placeholders.',
});
