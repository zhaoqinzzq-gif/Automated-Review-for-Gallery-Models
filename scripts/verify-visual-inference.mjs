import assert from 'node:assert/strict';import test from 'node:test';import {inferModelVisual} from '../src/inferModelVisual.ts';
test('compound vehicles override human or animal ownership modifiers, not character anatomy',()=>{for(const file of ['z-tripo-dbe118af-human stellar warship 3d model.glb','futuristic whale spaceship.glb','human spacecraft.fbx','ornate fantasy airship.glb'])assert.equal(inferModelVisual(file),'vehicle')});
test('real character names still require the head inspection path',()=>{for(const file of ['human soldier.glb','armored girl.fbx','female pilot.glb','robot warrior.glb'])assert.equal(inferModelVisual(file),'character')});
test('unrelated framing categories retain prior behavior',()=>{for(const [file,wanted]of [['whale.glb','organic'],['sci-fi turret.glb','prop'],['spacesuit helmet.fbx','hard-surface'],['ring station.glb','prop'],['truck.glb','vehicle']])assert.equal(inferModelVisual(file),wanted)});

