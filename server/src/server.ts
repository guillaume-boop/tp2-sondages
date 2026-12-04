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

const app = express();

const PORT = Number(process.env.PORT) || 4000;

const server = app.listen(PORT, () => console.log(`http://localhost:${PORT}`));

const io = new Server(server, { cors: { origin: "*" } });

// Participants connectés, par id de socket.
const connectedParticipantsBySocketId = new Map<string, Participant>();

const isPseudoAlreadyTakenByConnectedParticipant = (pseudo: string) => [...connectedParticipantsBySocketId.values()].some((participant) => participant.pseudo === pseudo);

// F1 : pseudo obligatoire, non vide, et pas déjà pris par un connecté.
io.use((socket, next) => {
    const pseudo: unknown = socket.handshake.auth.pseudo;
    if (typeof pseudo !== "string" || pseudo.trim() === "") return next(new Error("Pseudo manquant ou vide"));
    if (isPseudoAlreadyTakenByConnectedParticipant(pseudo.trim())) return next(new Error("Pseudo déjà pris"));
    next();
});

io.on("connection", (socket) => {
    const pseudo = String(socket.handshake.auth.pseudo).trim();
    connectedParticipantsBySocketId.set(socket.id, { pseudo, room: null });
    console.log("Connecté :", pseudo);

    socket.on("disconnect", () => {
        connectedParticipantsBySocketId.delete(socket.id);
        console.log("Parti :", pseudo);
    });
});
