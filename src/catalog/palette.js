import { clone, ensureRigDefaults } from "../engine/rig.js";
import { MODELS } from "./palette-data.js";

export { MODELS };

export function findModel(id) {
  return MODELS.find((model) => model.id === id) || MODELS[0];
}

export function rigFromModel(model) {
  const rig = clone(model);
  delete rig.group;
  delete rig.blurb;
  delete rig.tags;
  delete rig.target;
  rig.ampModelId = model.id;
  rig.nameMode = "model";
  rig.nameRaw = "";
  rig.profileId = null;
  rig.factory = true;
  rig.decision = {
    source: "preset",
    honestyKey: "honesty.preset",
    modelId: model.id,
    traits: [],
    phrases: [],
    confidence: "start",
    edited: false
  };
  return ensureRigDefaults(rig);
}
