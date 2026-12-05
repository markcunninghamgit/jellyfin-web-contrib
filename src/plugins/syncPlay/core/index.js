import * as Helper from './Helper';
import ManagerClass from './Manager';
import PlayerFactoryClass from './players/PlayerFactory';
import GenericPlayer from './players/GenericPlayer';
import TabCoordinator from './TabCoordinator';

const PlayerFactory = new PlayerFactoryClass();
const Manager = new ManagerClass(PlayerFactory);

export default {
    Helper,
    Manager,
    PlayerFactory,
    Players: {
        GenericPlayer
    },
    TabCoordinator
};
