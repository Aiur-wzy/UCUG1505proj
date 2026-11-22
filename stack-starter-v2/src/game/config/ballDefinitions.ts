import defaults from '../../shared/defaults.json';

export const ballDefinitions = [
  { id: 'normal', label: 'Normal', name: 'Sunny', description: 'A smooth, steady glide.', color: 0xe9b76c },
  { id: 'repel', label: 'Repel', name: 'Puff', description: 'Holds still and pushes nearby birds away.', color: 0x73bdb4 },
  { id: 'attract', label: 'Attract', name: 'Orbit', description: 'Holds still and pulls nearby birds closer.', color: 0x7faed5 },
  { id: 'sticky', label: 'Sticky', name: 'Peach', description: 'Sticks on contact, then releases.', color: 0xde8c83 },
] as const;
export type BallTypeId = typeof ballDefinitions[number]['id'];
export type Inventory = Record<BallTypeId, number>;
export const freshInventory = (): Inventory => ({ ...defaults.inventory });
export const isBallType = (id: string): id is BallTypeId => ballDefinitions.some(ball => ball.id === id);
