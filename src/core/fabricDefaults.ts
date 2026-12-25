import { BaseFabricObject } from 'fabric';

// Fabric 7 defaults to the centre. OpenBurn stores positions relative to the
// top left unless a shape explicitly specifies another origin.
Object.assign(BaseFabricObject.ownDefaults, { originX: 'left', originY: 'top' });
