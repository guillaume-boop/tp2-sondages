import express from "express";
import { Server } from "socket.io";

type Participant = {
    pseudo: string;
    room: string | null;
};

type Poll = {
    id: number;
    room: string;
    question: string;
    choices: string[];
    open: boolean;
};

type Vote = {
    pollId: Poll["id"];
    pseudo: Participant["pseudo"];
    choice: string;
};

type RoomJoinResponseSentToParticipant = { ok: true; room: string } | { ok: false; error: string };

type PollOpenResponseSentToModerator = { ok: true; poll: Poll } | { ok: false; error: string };

type PollCloseResponseSentToModerator = { ok: true } | { ok: false; error: string };

type VoteResponseSentToParticipant = { ok: true } | { ok: false; error: string };

const AVAILABLE_CONFERENCE_ROOMS = ["room1", "room2", "room3"];

const app = express();

const PORT = Number(process.env.PORT) || 4000;
const MODERATOR_TOKEN = process.env.MODERATOR_TOKEN;

const httpServer = app.listen(PORT, () => console.log(`http://localhost:${PORT}`));

const io = new Server(httpServer, { cors: { origin: "*" } });
const moderatorNamespace = io.of("/moderator");

const connectedParticipantsBySocketId = new Map<string, Participant>();

const isPseudoAlreadyTakenByConnectedParticipant = (pseudoToCheck: string) => [...connectedParticipantsBySocketId.values()].some((connectedParticipant) => connectedParticipant.pseudo === pseudoToCheck);

const getPseudosOfParticipantsPresentInRoom = (room: string) => [...connectedParticipantsBySocketId.values()].filter((connectedParticipant) => connectedParticipant.room === room).map((connectedParticipant) => connectedParticipant.pseudo);

const sendPresentPseudosToEveryoneInRoom = (room: string) => io.to(room).emit("room:participants", getPseudosOfParticipantsPresentInRoom(room));

const allPolls: Poll[] = [];
let nextPollId = 1;

const findOpenPollInRoom = (room: string) => allPolls.find((poll) => poll.room === room && poll.open);

const allVotes: Vote[] = [];

const getVoteCountPerChoiceOfPoll = (poll: Poll) => poll.choices.map((choice) => ({ choice, voteCount: allVotes.filter((vote) => vote.pollId === poll.id && vote.choice === choice).length }));

const hasPseudoAlreadyVotedInPoll = (pseudo: string, poll: Poll) => allVotes.some((vote) => vote.pollId === poll.id && vote.pseudo === pseudo);

const buildPollWithCurrentVoteCounts = (poll: Poll) => ({ poll, voteCountPerChoice: getVoteCountPerChoiceOfPoll(poll) });

const sendCurrentVoteCountsToRoomAndModerators = (poll: Poll) => {
    io.to(poll.room).emit("poll:results", buildPollWithCurrentVoteCounts(poll));
    moderatorNamespace.emit("poll:results", buildPollWithCurrentVoteCounts(poll));
};

const isNonEmptyString = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

const isListOfNonEmptyStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((item: unknown) => isNonEmptyString(item));

// Check pseudo
io.use((socket, next) => {
    const pseudoSentAtConnection: unknown = socket.handshake.auth.pseudo;
    if (typeof pseudoSentAtConnection !== "string" || pseudoSentAtConnection.trim() === "") return next(new Error("Pseudo manquant ou vide"));
    if (isPseudoAlreadyTakenByConnectedParticipant(pseudoSentAtConnection.trim())) return next(new Error("Pseudo déjà pris"));
    next();
});

io.on("connection", (socket) => {
    const connectedPseudo = String(socket.handshake.auth.pseudo).trim();
    connectedParticipantsBySocketId.set(socket.id, { pseudo: connectedPseudo, room: null });
    console.log("Connected:", connectedPseudo);
    socket.on("room:join", (requestedRoom: unknown, replyToParticipant: (response: RoomJoinResponseSentToParticipant) => void) => {
        if (typeof replyToParticipant !== "function") return;
        const connectedParticipant = connectedParticipantsBySocketId.get(socket.id);
        if (!connectedParticipant) return;
        if (typeof requestedRoom !== "string" || !AVAILABLE_CONFERENCE_ROOMS.includes(requestedRoom)) return replyToParticipant({ ok: false, error: "Salle inconnue" });
        const previousRoom = connectedParticipant.room;
        connectedParticipant.room = requestedRoom;
        socket.join(requestedRoom);
        replyToParticipant({ ok: true, room: requestedRoom });
        sendPresentPseudosToEveryoneInRoom(requestedRoom);
        const openPollInRequestedRoom = findOpenPollInRoom(requestedRoom);
        if (openPollInRequestedRoom) socket.emit("poll:opened", buildPollWithCurrentVoteCounts(openPollInRequestedRoom));
        if (previousRoom === null || previousRoom === requestedRoom) return;
        socket.leave(previousRoom);
        sendPresentPseudosToEveryoneInRoom(previousRoom);
    });

    socket.on("poll:vote", (voteRequest: unknown, replyToParticipant: (response: VoteResponseSentToParticipant) => void) => {
        if (typeof replyToParticipant !== "function") return;
        const votingParticipant = connectedParticipantsBySocketId.get(socket.id);
        if (!votingParticipant) return;
        const { pollId, choice } = (voteRequest ?? {}) as { pollId?: unknown; choice?: unknown };
        const pollToVoteIn = allPolls.find((poll) => poll.id === pollId);
        if (!pollToVoteIn) return replyToParticipant({ ok: false, error: "Sondage inconnu" });
        if (!pollToVoteIn.open) return replyToParticipant({ ok: false, error: "Sondage clos" });
        if (typeof choice !== "string" || !pollToVoteIn.choices.includes(choice)) return replyToParticipant({ ok: false, error: "Choix inconnu" });
        if (votingParticipant.room !== pollToVoteIn.room) return replyToParticipant({ ok: false, error: "Vous n'êtes pas dans la salle de ce sondage" });
        if (hasPseudoAlreadyVotedInPoll(votingParticipant.pseudo, pollToVoteIn)) return replyToParticipant({ ok: false, error: "Vous avez déjà voté" });
        allVotes.push({ pollId: pollToVoteIn.id, pseudo: votingParticipant.pseudo, choice });
        replyToParticipant({ ok: true });
        sendCurrentVoteCountsToRoomAndModerators(pollToVoteIn);
    });

    socket.on("disconnect", () => {
        const disconnectedParticipant = connectedParticipantsBySocketId.get(socket.id);
        connectedParticipantsBySocketId.delete(socket.id);
        console.log("Disconnected:", connectedPseudo);
        if (!disconnectedParticipant || disconnectedParticipant.room === null) return;
        sendPresentPseudosToEveryoneInRoom(disconnectedParticipant.room);
    });
});

// Check token
moderatorNamespace.use((socket, next) => {
    const tokenSentAtConnection: unknown = socket.handshake.auth.token;
    if (typeof tokenSentAtConnection !== "string" || tokenSentAtConnection !== MODERATOR_TOKEN) return next(new Error("Token animateur invalide"));
    next();
});

moderatorNamespace.on("connection", (socket) => {
    console.log("Moderator connected:", socket.id);

    socket.on("poll:open", (pollOpenRequest: unknown, replyToModerator: (response: PollOpenResponseSentToModerator) => void) => {
        if (typeof replyToModerator !== "function") return;
        const { room, question, choices } = (pollOpenRequest ?? {}) as { room?: unknown; question?: unknown; choices?: unknown };
        if (typeof room !== "string" || !AVAILABLE_CONFERENCE_ROOMS.includes(room)) return replyToModerator({ ok: false, error: "Salle inconnue" });
        if (!isNonEmptyString(question)) return replyToModerator({ ok: false, error: "Question manquante ou vide" });
        if (!isListOfNonEmptyStrings(choices) || choices.length < 2 || choices.length > 4) return replyToModerator({ ok: false, error: "Il faut entre 2 et 4 choix non vides" });
        const trimmedChoices = choices.map((choice) => choice.trim());
        if (findOpenPollInRoom(room)) return replyToModerator({ ok: false, error: "Un sondage est déjà ouvert dans cette salle" });
        const openedPoll: Poll = { id: nextPollId++, room, question: question.trim(), choices: trimmedChoices, open: true };
        allPolls.push(openedPoll);
        replyToModerator({ ok: true, poll: openedPoll });
        io.to(room).emit("poll:opened", buildPollWithCurrentVoteCounts(openedPoll));
    });

    socket.on("poll:close", (room: unknown, replyToModerator: (response: PollCloseResponseSentToModerator) => void) => {
        if (typeof replyToModerator !== "function") return;
        if (typeof room !== "string" || !AVAILABLE_CONFERENCE_ROOMS.includes(room)) return replyToModerator({ ok: false, error: "Salle inconnue" });
        const pollToClose = findOpenPollInRoom(room);
        if (!pollToClose) return replyToModerator({ ok: false, error: "Aucun sondage ouvert dans cette salle" });
        pollToClose.open = false;
        replyToModerator({ ok: true });
        io.to(room).emit("poll:closed", buildPollWithCurrentVoteCounts(pollToClose));
    });

    socket.on("disconnect", () => console.log("Moderator disconnected:", socket.id));
});
