import { WebSocket, WebSocketServer } from "ws";

 const wss = new WebSocketServer({ noServer: true });

const adminClients = new Set();



export default wss.on('connection', (ws) => {
    console.log('New client connected');
  
    // Send a welcome message to the client as JSON
    ws.send(JSON.stringify({ type: 'welcome', message: 'Welcome to the WebSocket server!' }));

    adminClients.add(ws);
  
    // Listen for messages from the client
    ws.on('message', (message) => {
      console.log('Received message:', (message));
  
      // Broadcast message to all clients in the `adminClients` set
      adminClients.forEach((client) => {
        if (client !== ws && client.readyState === WebSocket.OPEN) {
          client.send(JSON.stringify(message));
        }
      });
    });
  
    // Handle WebSocket disconnection
    ws.on('close', () => {
      console.log('Client disconnected');
      adminClients.delete(ws);  // Remove the client from the set
    });
  });


export const broadcast = (data) => {
    console.log("Broadcasting data to clients:", data);
    for (const client of adminClients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(JSON.stringify(data));
      }
    }
  };
  



//   module.exports = {wss , broadcast}
export {wss}
  