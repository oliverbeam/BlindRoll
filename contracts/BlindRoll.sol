// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64, euint8, externalEbool} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

contract BlindRoll is ZamaEthereumConfig {
    uint64 public constant POINTS_PER_ETH = 1_000_000;
    uint64 public constant GUESS_REWARD = 10_000;

    struct RoundInfo {
        euint8 dice;
        euint8 guessFlag;
        euint8 winFlag;
        bool awaitingGuess;
        uint64 roundsPlayed;
    }

    mapping(address => euint64) private balances;
    mapping(address => RoundInfo) private rounds;

    event Deposited(address indexed player, uint256 weiAmount, uint256 pointsMinted);
    event DiceRolled(address indexed player);
    event GuessSubmitted(address indexed player, bool awaitingNextRound);

    function deposit() external payable returns (euint64) {
        require(msg.value > 0, "No ETH sent");

        uint256 points = (msg.value * POINTS_PER_ETH) / 1 ether;
        require(points > 0, "Value too low");
        require(points <= type(uint64).max, "Amount too large");

        uint64 points64 = uint64(points);
        euint64 minted = FHE.asEuint64(points64);
        euint64 updatedBalance = FHE.add(balances[msg.sender], minted);
        balances[msg.sender] = updatedBalance;

        FHE.allowThis(updatedBalance);
        FHE.allow(updatedBalance, msg.sender);

        emit Deposited(msg.sender, msg.value, points);
        return updatedBalance;
    }

    function startRound() external returns (euint8) {
        euint8 randomRaw = FHE.randEuint8();
        euint8 bounded = FHE.rem(randomRaw, 6);
        euint8 dice = FHE.add(bounded, FHE.asEuint8(1));

        RoundInfo storage round = rounds[msg.sender];
        round.dice = dice;
        round.awaitingGuess = true;

        round.guessFlag = FHE.asEuint8(0);
        round.winFlag = FHE.asEuint8(0);
        FHE.allowThis(round.guessFlag);
        FHE.allow(round.guessFlag, msg.sender);
        FHE.allowThis(round.winFlag);
        FHE.allow(round.winFlag, msg.sender);

        FHE.allowThis(dice);
        FHE.allow(dice, msg.sender);

        emit DiceRolled(msg.sender);
        return dice;
    }

    function submitGuess(externalEbool encryptedGuess, bytes calldata inputProof) external returns (ebool) {
        RoundInfo storage round = rounds[msg.sender];
        require(round.awaitingGuess, "Roll dice first");

        ebool guessIsBig = FHE.fromExternal(encryptedGuess, inputProof);
        ebool isBigRoll = FHE.ge(round.dice, FHE.asEuint8(4));
        ebool isWin = FHE.eq(guessIsBig, isBigRoll);

        round.guessFlag = FHE.select(guessIsBig, FHE.asEuint8(1), FHE.asEuint8(0));
        round.winFlag = FHE.select(isWin, FHE.asEuint8(1), FHE.asEuint8(0));
        round.awaitingGuess = false;
        round.roundsPlayed += 1;

        euint64 reward = FHE.select(isWin, FHE.asEuint64(GUESS_REWARD), FHE.asEuint64(0));
        euint64 updatedBalance = FHE.add(balances[msg.sender], reward);
        balances[msg.sender] = updatedBalance;

        FHE.allowThis(round.dice);
        FHE.allow(round.dice, msg.sender);
        FHE.allowThis(round.guessFlag);
        FHE.allow(round.guessFlag, msg.sender);
        FHE.allowThis(round.winFlag);
        FHE.allow(round.winFlag, msg.sender);
        FHE.allowThis(updatedBalance);
        FHE.allow(updatedBalance, msg.sender);

        emit GuessSubmitted(msg.sender, false);
        return isWin;
    }

    function getEncryptedBalance(address player) external view returns (euint64) {
        return balances[player];
    }

    function getRoundState(address player)
        external
        view
        returns (euint8 dice, euint8 guessFlag, euint8 winFlag, bool awaitingGuess, uint64 roundsPlayed)
    {
        RoundInfo storage round = rounds[player];
        return (round.dice, round.guessFlag, round.winFlag, round.awaitingGuess, round.roundsPlayed);
    }
}
