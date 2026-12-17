// Engine Forge • assembly bay. The host owns the frame loop and the 2D fallback.
(() => {
  'use strict';
  const source = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/0.160.0/three.min.js';
  const tau = 2 * Math.PI;
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  let view, design, selected = null, conditions = {}, pick = null;
  const statusColors = { ok: 0x44efad, worn: 0xffad28, bad: 0xff424d };

  async function mount(element) {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const timeout = setTimeout(() => reject(new Error('Three.js timed out')), 10000);
      script.onload = () => { clearTimeout(timeout); resolve(); };
      script.onerror = () => { clearTimeout(timeout); reject(new Error('Cannot load Three.js')); };
      script.src = source;
      document.head.append(script);
    });
    view = workshop(window.THREE, element);
    if (design) view.build(design);
  }

  window.Workshop3D = {
    mount,
    highlight(id) {
      if (selected === id) return;
      selected = id;
      if (view) view.refresh();
    },
    setCondition(states) {
      conditions = { ...states };
      if (view) view.refresh();
    },
    onPick(fn) { pick = fn; },
    update(d) { design = d; if (view) view.build(d); },
    tick(rpm, load) { if (view) view.frame(rpm, load); }
  };

  function workshop(T, host) {
    const renderer = new T.WebGLRenderer({ antialias: true, alpha: false });
    const canvas = renderer.domElement;
    canvas.style.touchAction = 'none';
    canvas.setAttribute('aria-label', 'Engine workshop. Drag to orbit, pinch or scroll to zoom.');
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(39, 1, 0.06, 65);
    scene.background = new T.Color(0x263342);
    scene.fog = new T.Fog(0x263342, 7, 24);
    scene.add(new T.HemisphereLight(0xd1e5ff, 0x77685e, 1.16));
    function light(color, power, x, y, z) {
      const lamp = new T.DirectionalLight(color, power);
      lamp.position.set(x, y, z);
      scene.add(lamp);
      return lamp;
    }
    // Only the engine casts into this small shadow map. The room is a receiver.
    const keyLight = light(0xffe6c1, 2.65, 4, 7, 3);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(512, 512);
    Object.assign(keyLight.shadow.camera, { left:-4, right:4, top:4, bottom:-4, near:0.5, far:16 });
    keyLight.shadow.camera.updateProjectionMatrix();
    keyLight.shadow.normalBias = 0.018;
    keyLight.shadow.bias = -0.0006;
    light(0x62ebff, 3.2, -3, 4, -5);

    const steel = 0xaec1ce, chrome = 0xe2ebee, black = 0x17212b, gun = 0x435463;
    const red = 0xe55622, amber = 0xffb02e, brass = 0xd78e49, blue = 0x0a908f;
    const shapes = {
      box: new T.BoxGeometry(),
      drum: new T.CylinderGeometry(1, 1, 1, 16),
      hex: new T.CylinderGeometry(1, 1, 1, 6),
      shell: new T.CylinderGeometry(1, 1, 1, 10, 1, true, Math.PI / 2, Math.PI),
      ring: new T.TorusGeometry(1, 0.39, 8, 20)
    };
    const paint = new T.MeshPhongMaterial({ shininess: 24, specular: 0x242a31, flatShading: true });
    const liner = paint.clone();
    liner.side = T.DoubleSide;
    const finishes = {
      paint, liner, lamp: new T.MeshBasicMaterial(),
      metal: new T.MeshPhongMaterial({ specular: 0x9eb4c0, shininess: 42 }),
      rubber: new T.MeshPhongMaterial({ specular: 0x090e12, shininess: 7 }),
      enamel: new T.MeshPhongMaterial({ specular: 0x879da2, shininess: 64 }),
      // A depth-independent inspection pass keeps buried components visible.
      focus: new T.MeshBasicMaterial({ color: 0x70ffff, transparent: true, opacity: 0.57,
        depthTest: false, depthWrite: false })
    };
    const metals = new Set([chrome, steel, brass]);

    // Batch each shape and finish together, independent of cylinder count.
    const room = new T.Group(), motor = new T.Group();
    const batches = new Map();
    function group(parent, x = 0, y = 0, z = 0) {
      const node = new T.Group();
      node.position.set(x, y, z);
      node.partId = parent.partId;
      parent.add(node);
      return node;
    }
    function part(parent, kind, color, x, y, z, w, h, d) {
      const node = group(parent, x, y, z);
      node.scale.set(w, h, d);
      node.kind = kind;
      node.tint = color;
      node.finish = kind === 'lamp' ? 'lamp' : kind === 'shell' ? 'liner'
        : metals.has(color) ? 'metal' : color === black ? 'rubber'
        : color === red || color === blue || node.partId === 'block' ? 'enamel' : 'paint';
      return node;
    }
    const box = (p, ...args) => part(p, 'box', ...args);
    function drum(p, c, x, y, z, r, h, axis = 'y', kind = 'drum') {
      const node = part(p, kind, c, x, y, z, r, h, r);
      if (axis === 'x') node.rotation.z = -Math.PI / 2;
      if (axis === 'z') node.rotation.x = Math.PI / 2;
      return node;
    }
    function pipe(p, c, radius, ...points) {
      const up = new T.Vector3(0, 1, 0);
      for (let i = 1; i < points.length; i++) {
        const a = new T.Vector3(...points[i - 1]), b = new T.Vector3(...points[i]);
        const mid = a.clone().lerp(b, 0.5);
        const tube = drum(p, c, mid.x, mid.y, mid.z, radius, a.distanceTo(b) + radius * 0.45);
        tube.quaternion.setFromUnitVectors(up, b.sub(a).normalize());
      }
    }
    let dirty = true;
    function batch(root, fixed) {
      root.updateMatrixWorld(true);
      if (dirty || fixed) {
        const lists = new Map();
        function collect(node, finish) {
          const id = node.kind + ':' + finish;
          if (!lists.has(id)) lists.set(id, []);
          lists.get(id).push(node);
        }
        root.traverseVisible(node => {
          if (!node.kind) return;
          collect(node, fixed && node.finish !== 'lamp' ? 'paint' : node.finish);
          if (!fixed && selected && selected === node.partId) collect(node, 'focus');
        });
        for (const [id, nodes] of lists) {
          const [kind, finish] = id.split(':');
          const key = fixed ? 'room-' + id : id;
          let mesh = batches.get(key);
          if (!mesh || mesh.instanceMatrix.count < nodes.length) {
            if (mesh) { scene.remove(mesh); mesh.dispose(); }
            const material = finishes[finish];
            mesh = new T.InstancedMesh(shapes[kind] || shapes.box, material, 2 ** Math.ceil(Math.log2(nodes.length)));
            mesh.frustumCulled = false;
            mesh.pickable = !fixed && finish !== 'focus';
            mesh.castShadow = mesh.pickable;
            mesh.receiveShadow = fixed && finish !== 'lamp';
            mesh.renderOrder = finish === 'focus' ? 2 : 0;
            if (!fixed) mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
            batches.set(key, mesh);
            scene.add(mesh);
          }
          mesh.nodes = nodes;
          mesh.count = nodes.length;
          if (finish !== 'focus') {
            const color = new T.Color();
            nodes.forEach((node, i) => {
              const status = statusColors[conditions[node.partId]];
              mesh.setColorAt(i, color.setHex(status || node.tint));
            });
            mesh.instanceColor.needsUpdate = true;
          }
        }
        for (const [key, mesh] of batches) {
          if (!fixed && !key.startsWith('room-') && !lists.has(key)) {
            mesh.count = 0;
            mesh.nodes = [];
          }
        }
      }
      for (const [key, mesh] of batches) {
        if (!mesh.count || key.startsWith('room-') !== fixed) continue;
        for (let i = 0; i < mesh.count; i++) mesh.setMatrixAt(i, mesh.nodes[i].matrixWorld);
        mesh.instanceMatrix.needsUpdate = true;
      }
    }

    // Concrete expansion joints, painted safety lines, trusses and strip lights.
    const floor = -2.35;
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
      box(room, (i + j) % 2 ? 0x454f5c : 0x424c57, i * 3, floor - 0.08, j * 3, 2.98, 0.16, 2.98);
    }
    for (let i = 0; i < 4; i++) {
      const wall = group(room);
      wall.rotation.y = i * tau / 4;
      box(wall, 0x475969, 0, 2, -11, 22, 10, 0.2);
      box(wall, 0x233544, 0, -1, -10.8, 22, 3, 0.2);
      box(wall, amber, 0, 0.5, -10.64, 22, 0.08, 0.1);
      box(wall, amber, 0, floor + 0.006, -2.8, 5.7, 0.01, 0.1);
      for (let x = -10; x <= 10; x += 4) {
        box(wall, gun, x, 2, -10.5, 0.28, 9, 0.4);
        box(wall, black, x, 5, -6, 0.3, 0.28, 10);
        part(wall, 'lamp', 0xeaffff, x, 4.8, -5, 0.24, 0.1, 4);
        part(wall, 'lamp', 0xc7e7ef, x, 2.9, -10.6, 3.5, 0.12, 0.1);
      }
      // Bench, drawer chests, hanging combination spanners and screwdrivers.
      const bench = group(wall, -3, floor, -8);
      box(bench, 0x162a38, 0, 2.7, -0.7, 6, 2.5, 0.18);
      box(bench, 0x996642, 0, 1.5, 0, 6.3, 0.16, 1.7);
      part(bench, 'lamp', 0xffedbb, 0, 4, -0.52, 6, 0.08, 0.24);
      for (const x of [-2, 2]) {
        box(bench, red, x, 0.72, 0, 1.7, 1.44, 1.4);
        for (let j = 0; j < 4; j++) box(bench, steel, x, 0.28 + j * 0.32, 0.73, 1.3, 0.05, 0.07);
      }
      for (let j = 0; j < 12; j++) {
        const x = -2.5 + j * 0.45;
        box(bench, steel, x, 2.9, -0.53, 0.07, 1.2 - j * 0.055, 0.08);
        if (j < 6) part(bench, 'ring', steel, x, 3.5 - j * 0.0275, -0.53, 0.1, 0.1, 0.1);
        else drum(bench, j % 2 ? amber : red, x, 2.5, -0.53, 0.09, 0.4);
      }
    }
    // Ribbed roller doors, service columns, illuminated pegboards and tyre stacks.
    for (let i = 0; i < 4; i++) {
      const bay = group(room);
      bay.rotation.y = i * tau / 4;
      box(bay, black, 4, 0, -10.3, 6, 5.4, 0.12);
      for (let j = 0; j < 18; j++)
        box(bay, 0x304253, 4, floor + j * 0.28, -10.14, 5.6, 0.25, 0.1);
      for (const x of [1, 7, -7]) {
        box(bay, 0x192638, x, 0.8, -9.9, 0.45, 6.3, 0.5);
        part(bay, 'lamp', 0x9affef, x, 1.6, -9.63, 0.09, 3.5, 0.04);
        for (let j = 0; j < 5; j++)
          box(bay, amber, x, floor + 0.23 + j * 0.34, -9.61, 0.45, 0.14, 0.06).rotation.z = 0.42;
      }
      for (let j = 0; j < 4; j++) {
        const tyre = part(bay, 'ring', black, -7, floor + 0.22 + j * 0.42, -7, 0.62, 0.62, 0.52);
        tyre.rotation.x = Math.PI / 2;
      }
      for (let j = 0; j < 9; j++) {
        const x = -3.7 + j * 0.19;
        drum(bay, steel, x, floor + 1.72, -8, 0.075, 0.29);
        drum(bay, j % 2 ? blue : red, x, floor + 1.9, -8, 0.07, 0.08);
      }
      box(bay, 0x17222e, -3, floor + 4.13, -8.5, 6.2, 0.19, 0.62);
      part(bay, 'lamp', 0xffd587, -3, floor + 4, -8.22, 6, 0.08, 0.09);
      box(bay, 0x29333c, -3, floor + 0.012, -8, 6.6, 0.02, 2.1);
    }
    box(room, black, 0, 6, 0, 23, 0.2, 23);
    // Rolling stand and contact shadow.
    drum(room, 0x37434c, 0, floor + 0.008, 0, 1.48, 0.01).scale.z = 1.08;
    for (const x of [-0.76, 0.76]) {
      box(room, red, x, floor + 0.32, 0, 0.19, 0.2, 2.18);
      for (const z of [-0.91, 0.91]) {
        drum(room, black, x, floor + 0.15, z, 0.15, 0.18, 'x');
        drum(room, steel, x, floor + 0.15, z, 0.07, 0.2, 'x');
      }
    }
    box(room, red, 0, floor + 0.34, 0, 1.6, 0.2, 0.22);
    box(room, red, 0, -1.48, 0, 0.31, 1.12, 0.31);
    box(room, black, 0, -1.03, 0, 0.34, 0.14, 0.34);
    batch(room, true);

    const slots = new Map(), retiring = [];
    let cut = false, angle = 0, last = 0, size = 1, targetSize = 1;
    // Replace only changed assemblies. Keep at most one outgoing copy per
    // slot when the user scrubs a dimension slider or taps choices rapidly.
    const assemblyIds = { case: 'block', drive: 'crank', heads: 'cam', cooling: 'radiator' };
    function install(name, key, direction, make) {
      const old = slots.get(name);
      if (old && old.key === key) return;
      const previous = retiring.findIndex(a => a.name === name);

      // Coalesce slider changes while the new part is still moving in.
      const moving = old && old.progress < 1;
      if (moving) motor.remove(old.root);
      else if (old) {
        if (previous >= 0) motor.remove(retiring.splice(previous, 1)[0].root);
        retiring.push(old);
      }
      const root = group(motor);
      root.partId = assemblyIds[name] || name;
      const assembly = { name, key, root, direction, progress: moving ? old.progress : old ? 0 : 1, covers: [], shells: [], motion: [] };
      make(assembly);
      slots.set(name, assembly);
      dirty = true;
    }
    function cover(a, parent) {
      const node = group(parent);
      node.visible = !cut;
      a.covers.push(node);
      return node;
    }
    function build(d) {
      const count = Number(d.layout.slice(1)), banks = d.layout[0] === 'I' ? 1 : 2;
      const flat = d.layout[0] === 'F', rows = count / banks;
      const bankAngle = flat ? Math.PI / 2 : d.layout === 'V6' ? Math.PI / 6 : Math.PI / 4;
      const bore = d.bore / 100, radius = d.stroke / 200, rod = 3.6 * radius + 0.22;
      const pitch = bore + 0.21, length = pitch * rows, half = length / 2;
      const deck = rod + radius + 0.24, base = radius + 0.23;
      const width = Math.max(bore + 0.2, 2 * base);
      const reach = banks === 1 ? width / 2 : (deck + 0.45) * Math.sin(bankAngle) + bore * 0.44;
      const top = flat ? width / 2 : (deck + 0.45) * (banks === 1 ? 1 : Math.cos(bankAngle)) + (banks === 2 ? bore * 0.4 : 0);
      const geometry = [d.layout, d.bore, d.stroke].join('/');
      const material = d.block === 'alu' ? 0xb5c4cc : 0x506073;
      const stagger = banks === 1 ? 0 : Math.min(0.12, pitch * 0.16);
      const key = geometry + '/' + d.block;
      targetSize = Math.min(1.44, 2.2 / (top + base + 0.34), 3.65 / (length + 0.62), 1.85 / (reach + 0.32));
      if (!slots.size) size = targetSize;

      function cylinders(a, draw) {
        for (let i = 0; i < rows; i++) for (let j = 0; j < banks; j++) {
          const sign = j ? 1 : -1;
          const bank = group(a.root, (i - (rows - 1) / 2) * pitch + sign * stagger);
          bank.rotation.x = banks === 1 ? 0 : sign * bankAngle;
          draw(bank, i, j);
        }
      }
      install('case', key, 0, a => {
        box(cover(a, a.root), material, 0, 0, 0, length, base * 1.82, width);
        box(a.root, black, 0, -base, 0, length + 0.08, 0.14, width + 0.06);
        box(a.root, gun, 0, -base - 0.13, 0, length * 0.87, 0.17, width * 0.86);
        for (const side of [-1, 1]) {
          box(a.root, red, 0, -base - 0.19, side * width * 0.43, length * 0.8, 0.1, 0.13);
          for (const x of [-half * 0.65, half * 0.65])
            drum(a.root, chrome, x, -base - 0.11, side * width * 0.43, 0.053, 0.1, 'y', 'hex');
        }
      });
      install('drive', [geometry, d.crank, d.pistons, d.rods].join('/'), 0, a => {
        const shaft = group(a.root);
        const metal = { cast: gun, forged: steel, billet: chrome }[d.crank];
        a.motion.push(theta => { shaft.rotation.x = theta; });
        for (const side of [-1, 1]) {
          const x = side * (half + 0.12);
          if (side < 0) drum(shaft, black, -half, 0, 0, base, 0.06, 'x').partId = 'seals';
          drum(shaft, black, x, 0, 0, base * 0.93, 0.21, 'x');
          drum(shaft, steel, x, 0, 0, base * 0.7, 0.23, 'x');
          drum(shaft, gun, x, 0, 0, base * 0.5, 0.24, 'x');
          drum(shaft, amber, x, 0, 0, 0.09, 0.29, 'x', 'hex');
          for (let k = 0; k < 6; k++)
            drum(shaft, chrome, x, base * 0.36 * Math.cos(k * tau / 6), base * 0.36 * Math.sin(k * tau / 6), 0.034, 0.26, 'x', 'hex');
        }
        cylinders(a, (bank, i, j) => {
          const phases = { 4: [0, 2, 2, 0], 6: [0, 2, 4, 4, 2, 0] };
          const phase = (d.layout === 'V8' ? [0, 1, 3, 2][i] : phases[rows] ? phases[rows][i] : i) * tau / rows + (flat ? j * Math.PI : 0);
          const crank = group(shaft, bank.position.x);
          crank.rotation.x = phase;
          const span = banks === 1 ? Math.min(pitch, 0.52) : stagger * 2;
          drum(crank, brass, 0, radius, 0, 0.075, span * 0.66, 'x').partId = 'bearings';
          for (const side of [-1, 1]) {
            box(crank, metal, side * span * 0.32, radius * 0.28, 0, 0.065, 1.65 * radius, 0.15);
            drum(crank, metal, side * span * 0.32, -radius * 0.4, 0, 0.13, 0.07, 'x');
            const gap = banks === 1 || (j ? side > 0 : side < 0) ? pitch / 2 - stagger : stagger;
            drum(crank, steel, side * (gap + span * 0.32) / 2, 0, 0, 0.087, gap - span * 0.32 + 0.02, 'x');
          }
          const piston = group(bank), link = group(bank);
          piston.partId = 'pistons';
          link.partId = 'rods';
          drum(piston, d.pistons === 'forged' ? chrome : steel, 0, 0.035, 0, bore * 0.48, 0.31);
          for (const y of [0.08, 0.135]) drum(piston, black, 0, y, 0, bore * 0.49, 0.026);
          drum(piston, brass, 0, 0, 0, 0.047, bore, 'z');
          box(link, { cast: steel, forged: chrome, ti: brass }[d.rods], 0, rod / 2, 0, 0.08, rod, 0.12);
          drum(link, chrome, 0, 0, 0, 0.115, 0.11, 'x').partId = 'bearings';
          // Resolve the crank throw in bank coordinates. Rod length stays fixed.
          a.motion.push(theta => {
            const t = theta + phase - bank.rotation.x;
            const y = radius * Math.cos(t), z = radius * Math.sin(t);
            piston.position.y = y + Math.sqrt(rod * rod - z * z);
            link.position.set(0, y, z);
            link.rotation.x = -Math.asin(z / rod);
          });
        });
      });
      install('cylinders', key, 1, a => cylinders(a, bank => {
        const height = deck - base;
        const barrel = group(bank, 0, base + height / 2);
        drum(cover(a, barrel), material, 0, 0, 0, bore / 2 + 0.074, height);
        const shell = drum(barrel, gun, 0, 0, 0, bore / 2 + 0.05, height, 'y', 'shell');
        shell.visible = cut;
        a.shells.push(shell);
        box(bank, material, 0, deck + 0.07, 0, pitch, 0.16, pitch).partId = 'head';
        box(bank, gun, 0, deck - 0.03, 0, pitch, 0.045, pitch).partId = 'gasket';
        box(bank, black, 0, deck + 0.16, 0, pitch, 0.04, pitch).partId = 'seals';
        for (const s of [-1, 1]) {
          drum(bank, brass, 0, deck + 0.055, s * pitch * 0.51, 0.09, 0.17, 'z');
          for (const x of [-1, 1])
            drum(bank, chrome, x * pitch * 0.4, deck + 0.2, s * pitch * 0.42, 0.038, 0.06, 'y', 'hex');
        }
      }));
      install('cooling', geometry + d.cooling, -1, a => {
        if (d.cooling === 'air') {
          a.root.partId = 'cylinders';
          cylinders(a, bank => {
            const fins = cover(a, bank);
            for (let y = base + 0.06; y < deck; y += 0.125)
              drum(fins, steel, 0, y, 0, bore / 2 + 0.116, 0.032);
          });
        } else {
          const x = -half - 0.43;
          box(a.root, black, x, 0.28, 0, 0.14, 1.25, 1.6);
          for (let i = -6; i <= 6; i++) box(a.root, gun, x, 0.28, i * 0.115, 0.16, 1.12, 0.045);
          pipe(a.root, black, 0.074, [x, 0.8, 0.63], [x, top * 0.84, 0.63], [-half, top * 0.84, banks === 1 ? 0 : reach * 0.8]);
          drum(a.root, chrome, x, 0.94, 0.63, 0.088, 0.08).partId = 'thermostat';
          drum(a.root, blue, half, base * 0.75, width * 0.37, 0.14, 0.19, 'x').partId = 'waterpump';
        }
      });
      install('heads', geometry + d.valvetrain, 0, a => cylinders(a, bank => {
        const twin = d.valvetrain === 'dohc', pushrod = d.valvetrain === 'ohv';
        for (const offset of twin ? [-0.22, 0.22] : [0]) {
          const z = pitch * offset, h = pushrod ? 0.15 : 0.26;
          box(bank, pushrod ? gun : red, 0, deck + 0.18 + h / 2, z, pitch * 0.99, h, pitch * (twin ? 0.36 : 0.7));
          for (const s of [-1, 1]) {
            box(bank, chrome, 0, deck + 0.19 + h, z + s * pitch * 0.08, pitch * 0.94, 0.025, 0.027);
            if (pushrod) drum(cover(a, bank), chrome, s * bore * 0.22, (deck + base) / 2, pitch / 2, 0.03, deck - base);
          }
        }
        drum(bank, amber, 0, deck + 0.24, 0, 0.06, 0.18, 'y', 'hex');
      }));
      install('service', geometry + d.induction, -1, a => {
        const inlet = group(a.root);
        inlet.partId = 'intake';
        const z = -reach - 0.14;
        pipe(inlet, black, 0.108, [-half, 0.28, z], [0, 0.28, z], [0, flat ? 0 : top * 0.8, -reach * 0.72]);
        if (d.induction !== 'carb') box(inlet, blue, -half * 0.66, 0.39, z, 0.19, 0.16, 0.19).partId = 'sensors';
        cylinders(a, bank => {
          const cap = pitch * 0.39;
          const plug = group(bank, -pitch * 0.24, deck + 0.22, cap);
          plug.partId = 'ignition';
          drum(plug, chrome, 0, 0, 0, 0.047, 0.22);
          drum(plug, red, 0, 0.15, 0, 0.062, 0.16);
          if (d.induction !== 'carb') box(plug, gun, 0, 0.23, 0, 0.135, 0.09, 0.15);
          const fuel = group(bank, 0, deck + 0.17, -cap);
          fuel.partId = 'fuel';
          const carb = d.induction === 'carb';
          drum(fuel, brass, 0, 0.09, 0, carb ? 0.114 : 0.056, 0.28);
          drum(fuel, black, 0, 0.26, 0, carb ? 0.14 : 0.069, 0.07);
          const exhaust = cover(a, bank);
          exhaust.partId = 'exhaust';
          pipe(exhaust, brass, 0.065, [0, deck + 0.05, cap], [0, deck + 0.05, cap + 0.32],
            [pitch * 0.27, deck - 0.2, cap + 0.37], [pitch * 0.27, base, cap + 0.37]);
          drum(exhaust, gun, 0, base, cap + 0.37, 0.089, pitch, 'x');
        });
      });
      install('intake', geometry + d.aspiration + (d.aspiration === 'turbo' ? d.turbo : ''), 0, a => {
        if (d.aspiration === 'turbo') {
          a.root.partId = 'turbo';
          const r = { s: 0.19, m: 0.25, l: 0.33 }[d.turbo];
          const x = half * 0.55, y = top * 0.61, z = reach + r + 0.16;
          pipe(a.root, brass, 0.088, [x, y, z], [x, y, reach * 0.65], [x, flat ? 0 : top - 0.35, reach * 0.77]);
          pipe(a.root, blue, 0.065, [x - r, y, z], [-half * 0.55, y, z], [-half * 0.55, top * 0.78, reach * 0.61]);
          drum(a.root, brass, x, y, z - r * 0.6, r, r, 'z');
          part(a.root, 'ring', steel, x, y, z, r, r, r);
          drum(a.root, black, x, y, z, r * 0.71, r * 0.39, 'z');
          const rotor = group(a.root, x, y, z + r * 0.24);
          for (let i = 0; i < 5; i++)
            box(rotor, chrome, 0, 0, 0, r * 1.15, r * 0.1, 0.028).rotation.z = i * Math.PI / 5;
          drum(rotor, amber, 0, 0, 0, r * 0.2, 0.09, 'z', 'hex');
          a.motion.push(theta => { rotor.rotation.z = theta * 5; });
        } else if (d.aspiration === 'sc') {
          a.root.partId = 'supercharger';
          box(a.root, gun, 0, top + 0.09, 0, length * 0.74, flat ? 0.7 : 0.29, 0.58);
          for (const z of [-0.17, 0.17])
            drum(a.root, steel, 0, top + 0.25, z, 0.19, length * 0.85, 'x');
          box(a.root, black, 0, top + 0.46, 0, length * 0.55, 0.15, 0.53);
          const x = half + 0.12;
          drum(a.root, gun, half, top + 0.25, 0, 0.16, length * 0.16 + 0.33, 'x');
          for (const s of [-1, 1])
            pipe(a.root, black, 0.04, [x, top + 0.25, s * 0.15], [x, 0, s * base * 0.95]);
        }
      });
      install('intercooler', geometry + d.intercooler, -1, a => {
        if (!d.intercooler) return;
        const z = -reach - 0.26, w = Math.max(1, length * 0.76);
        box(a.root, gun, 0, 0.25, z, w, 0.66, 0.15);
        for (let i = -4; i <= 4; i++) box(a.root, chrome, 0, 0.25 + i * 0.069, z, w, 0.03, 0.17);
        for (const s of [-1, 1]) {
          box(a.root, blue, s * w / 2, 0.25, z, 0.15, 0.69, 0.2);
          pipe(a.root, steel, 0.065, [s * w / 2, 0.49, z], [s * w / 2, 0.85, z], [s * w / 2, flat ? 0 : top * 0.68, -reach * 0.6]);
        }
      });
      motor.userData.bottom = base + 0.24;
      motor.userData.top = top + (d.aspiration === 'sc' ? 0.5 : 0);
      motor.userData.span = Math.max(length + 1, reach * 2 + 1);
    }

    let yaw = 0.54, elevation = 0.21, zoom = 1;
    const pointers = new Map();
    function distance() {
      const [a, b] = pointers.values();
      return Math.hypot(a.x - b.x, a.y - b.y);
    }
    // Raycast only on taps. Instance bounds change as the crank turns or parts swap.
    const ray = new T.Raycaster();
    let tap;
    function inspect(e) {
      const rect = canvas.getBoundingClientRect();
      ray.setFromCamera({
        x: (e.clientX - rect.left) * 2 / rect.width - 1,
        y: 1 - (e.clientY - rect.top) * 2 / rect.height
      }, camera);
      const hits = [];
      for (const mesh of batches.values()) {
        if (!mesh.pickable || !mesh.count) continue;
        mesh.boundingSphere = null;
        ray.intersectObject(mesh, false, hits);
      }
      for (const hit of hits) {
        const id = hit.object.nodes[hit.instanceId].partId;
        if (id) { pick(id); return; }
      }
    }
    canvas.onpointerdown = e => {
      tap = !pointers.size && pick ? { x:e.clientX, y:e.clientY, callback:pick } : null;
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    canvas.onpointermove = e => {
      const point = pointers.get(e.pointerId);
      if (!point) return;
      if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 7) tap = null;
      const before = pointers.size === 2 ? distance() : 0;
      if (pointers.size === 1) {
        yaw -= (e.clientX - point.x) * 0.009;
        elevation = clamp(elevation + (e.clientY - point.y) * 0.009, -0.14, 1.37);
      }
      point.x = e.clientX;
      point.y = e.clientY;
      if (before) zoom = clamp(zoom * distance() / before, 0.67, 2.5);
    };
    canvas.onpointerup = e => {
      if (tap && tap.callback === pick && pointers.has(e.pointerId)) inspect(e);
      tap = null;
      pointers.delete(e.pointerId);
    };
    canvas.onpointercancel = canvas.onlostpointercapture = e => {
      tap = null;
      pointers.delete(e.pointerId);
    };
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      zoom = clamp(zoom * Math.exp(-0.0014 * e.deltaY * (e.deltaMode ? 16 : 1)), 0.67, 2.5);
    }, { passive: false });
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const label = document.createElement('output');
    label.className = 'inspection-label';
    function refresh() {
      dirty = true;
      label.hidden = !selected;
      if (!selected) return;
      finishes.focus.opacity = 0.57;
      const status = conditions[selected];
      label.dataset.condition = status || '';
      const name = { waterpump: 'Water pump', cam: 'Camshaft', gasket: 'Head gasket' }[selected] || selected;
      label.textContent = name + (status ? ' · ' + status : '');
    }
    refresh();
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.textContent = 'Cutaway';
    toggle.className = 'cutaway';
    toggle.setAttribute('aria-pressed', 'false');
    toggle.onclick = () => {
      cut = !cut;
      toggle.setAttribute('aria-pressed', String(cut));
      for (const a of [...slots.values(), ...retiring]) {
        for (const node of a.covers) node.visible = !cut;
        for (const shell of a.shells) shell.visible = cut;
      }
      dirty = true;
    };
    host.append(canvas, toggle, label);

    let width, height;
    const stand = group(motor);
    const post = box(stand, steel, 0, 0, 0, 0.22, 1, 0.22);
    function animate(a, dt, outgoing) {
      a.progress = clamp(a.progress + (outgoing ? -1 : 1) * dt * 2.8, 0, 1);
      const t = 1 - a.progress * a.progress * (3 - 2 * a.progress);
      a.root.position.set(a.direction * t * (outgoing ? -3 : 3), a.direction ? t * 0.4 : t * 2.65, 0);
      a.root.scale.setScalar(Math.max(0.001, 1 - t * t));
      for (const move of a.motion) move(angle);
      if (cut) for (const shell of a.shells) {
        // Keep the open half facing the camera, including on the horizontal banks.
        const bankAngle = shell.parent.parent.rotation.x;
        shell.rotation.y = Math.atan2(camera.position.x, camera.position.z * Math.cos(bankAngle) +
          (camera.position.y - motor.position.y) * Math.sin(bankAngle));
      }
    }
    function frame(rpm, load) {
      const w = host.clientWidth, h = host.clientHeight;
      if (!w || !h || !slots.size) return;
      if (w !== width || h !== height) {
        width = w;
        height = h;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(850000 / (w * h))));
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      }
      const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      angle = (angle + dt * tau * Math.min(3.6, rpm / 3300)) % tau;
      const shake = rpm > 0 ? 0.017 * clamp(load, 0, 1) : 0;
      size += (targetSize - size) * (1 - Math.exp(-dt * 10));
      const { bottom, top, span } = motor.userData;
      motor.scale.setScalar(size);
      motor.position.set(shake * Math.sin(angle * 3), -0.66 + bottom * size, shake * Math.cos(angle * 2));
      motor.rotation.x = shake * Math.sin(angle * 2);
      post.scale.y = 0.42 / size;
      post.position.y = -bottom - 0.21 / size;
      const center = -0.66 + (top + bottom) * size * 0.5;
      const dist = Math.min(9.8, Math.max(5.4, 1.95 * span * size / camera.aspect) / zoom);
      const horizontal = dist * Math.cos(elevation);
      camera.position.set(horizontal * Math.sin(yaw), Math.max(floor + 0.15, center + dist * Math.sin(elevation)), horizontal * Math.cos(yaw));
      camera.lookAt(0, center + 0.12, 0);
      for (const a of slots.values()) animate(a, dt, false);
      for (let i = retiring.length - 1; i >= 0; i--) {
        const a = retiring[i];
        animate(a, dt, true);
        if (!a.progress) {
          motor.remove(a.root);
          retiring.splice(i, 1);
          dirty = true;
        }
      }
      batch(motor, false);
      dirty = false;
      if (selected && !reduceMotion.matches) finishes.focus.opacity = 0.53 + 0.16 * Math.sin(now * 0.006);
      renderer.render(scene, camera);
    }
    return { build, frame, refresh };
  }
})();
