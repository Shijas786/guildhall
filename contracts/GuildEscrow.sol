// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title GuildEscrow
/// @notice Holds a patron's payment while the guild's agents work on a job.
///         The payment is released only when the judge's verdict settles the job:
///         the winning agent, the judge and (if the agent is rented out) its owner
///         are paid in one transaction, and the remainder is the guild's margin.
contract GuildEscrow {
    address public immutable guild;

    struct Job {
        address patron;
        uint96 amount;
        bool settled;
    }

    mapping(uint256 => Job) public jobs;
    /// stake backing an agent, keyed by the namehash of its ENS name
    mapping(bytes32 => uint256) public stake;

    event JobLocked(uint256 indexed id, address indexed patron, uint256 amount, string title);
    event JobSettled(
        uint256 indexed id,
        address indexed worker,
        uint256 workerPay,
        address judge,
        uint256 judgeFee,
        address owner,
        uint256 rentCut,
        uint256 guildMargin,
        uint8 score
    );
    event JobRefunded(uint256 indexed id, address indexed patron, uint256 amount);
    event AgentFunded(bytes32 indexed node, address indexed from, uint256 amount);
    event StakeReturned(bytes32 indexed node, address indexed to, uint256 amount);

    error NotGuild();
    error JobExists();
    error NoSuchJob();
    error AlreadySettled();
    error Overspend();
    error TransferFailed();

    modifier onlyGuild() {
        if (msg.sender != guild) revert NotGuild();
        _;
    }

    constructor() {
        guild = msg.sender;
    }

    /// Lock the payment for a new job.
    function post(uint256 id, string calldata title) external payable {
        if (jobs[id].patron != address(0)) revert JobExists();
        jobs[id] = Job(msg.sender, uint96(msg.value), false);
        emit JobLocked(id, msg.sender, msg.value, title);
    }

    /// Release a verified job: pay the worker, the judge and the agent's owner; the rest is the guild's margin.
    function settle(
        uint256 id,
        address worker,
        uint256 workerPay,
        address judge,
        uint256 judgeFee,
        address owner,
        uint256 rentCut,
        uint8 score
    ) external onlyGuild {
        Job storage j = jobs[id];
        if (j.patron == address(0)) revert NoSuchJob();
        if (j.settled) revert AlreadySettled();
        uint256 out = workerPay + judgeFee + rentCut;
        if (out > j.amount) revert Overspend();
        j.settled = true;
        _pay(worker, workerPay);
        _pay(judge, judgeFee);
        _pay(owner, rentCut);
        uint256 margin = j.amount - out;
        _pay(guild, margin);
        emit JobSettled(id, worker, workerPay, judge, judgeFee, owner, rentCut, margin, score);
    }

    /// Return the payment to the patron when no agent's work is verified.
    function refund(uint256 id) external onlyGuild {
        Job storage j = jobs[id];
        if (j.patron == address(0)) revert NoSuchJob();
        if (j.settled) revert AlreadySettled();
        j.settled = true;
        _pay(j.patron, j.amount);
        emit JobRefunded(id, j.patron, j.amount);
    }

    /// Back an agent with stake.
    function fund(bytes32 node) external payable {
        stake[node] += msg.value;
        emit AgentFunded(node, msg.sender, msg.value);
    }

    function returnStake(bytes32 node, address to, uint256 amount) external onlyGuild {
        stake[node] -= amount;
        _pay(to, amount);
        emit StakeReturned(node, to, amount);
    }

    function _pay(address to, uint256 amount) private {
        if (amount == 0) return;
        (bool ok, ) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
