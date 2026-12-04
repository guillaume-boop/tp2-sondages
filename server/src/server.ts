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

const AVAILABLE_CONFERENCE_ROOMS = ["room1", "room2", "room3"];

const app = express();

const PORT = Number(process.env.PORT) || 4000;
const MODERATOR_TOKEN = process.env.MODERATOR_TOKEN;

const httpServer = app.listen(PORT, () => console.log(`http://localhost:${PORT}`));

const io = new Server(httpServer, { cors: { origin: "*" } });

const connectedParticipantsBySocketId = new Map<string, Participant>();

const isPseudoAlreadyTakenByConnectedParticipant = (pseudoToCheck: string) => [...connectedParticipantsBySocketId.values()].some((connectedParticipant) => connectedParticipant.pseudo === pseudoToCheck);

const getPseudosOfParticipantsPresentInRoom = (room: string) => [...connectedParticipantsBySocketId.values()].filter((connectedParticipant) => connectedParticipant.room === room).map((connectedParticipant) => connectedParticipant.pseudo);

const sendPresentPseudosToEveryoneInRoom = (room: string) => io.to(room).emit("room:participants", getPseudosOfParticipantsPresentInRoom(room));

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
        if (previousRoom === null || previousRoom === requestedRoom) return;
        socket.leave(previousRoom);
        sendPresentPseudosToEveryoneInRoom(previousRoom);
    });

    socket.on("disconnect", () => {
        const disconnectedParticipant = connectedParticipantsBySocketId.get(socket.id);
        connectedParticipantsBySocketId.delete(socket.id);
        console.log("Disconnected:", connectedPseudo);
        if (!disconnectedParticipant || disconnectedParticipant.room === null) return;
        sendPresentPseudosToEveryoneInRoom(disconnectedParticipant.room);
    });
});

const moderatorNamespace = io.of("/moderator");

// Check token
moderatorNamespace.use((socket, next) => {
    const tokenSentAtConnection: unknown = socket.handshake.auth.token;
    if (typeof tokenSentAtConnection !== "string" || tokenSentAtConnection !== MODERATOR_TOKEN) return next(new Error("Token animateur invalide"));
    next();
});

moderatorNamespace.on("connection", (socket) => {
    console.log("Moderator connected:", socket.id);
    socket.on("disconnect", () => console.log("Moderator disconnected:", socket.id));
});
