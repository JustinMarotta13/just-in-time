"use client";

import { useState, useEffect } from "react";
import { CheckCircle2, Circle, Clock } from "lucide-react";

export default function JiraSidebar({ selectedEvent, onLinkTicket }: { selectedEvent: any, onLinkTicket: (ticketId: string) => void }) {
  const [issues, setIssues] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchIssues() {
      try {
        const res = await fetch('/api/jira');
        if (res.ok) {
          const data = await res.json();
          setIssues(data.issues || []);
        }
      } catch (error) {
        console.error("Failed to fetch issues", error);
      } finally {
        setLoading(false);
      }
    }

    fetchIssues();
  }, []);

  return (
    <div className="w-80 bg-white border-l border-gray-200 h-full flex flex-col">
      <div className="p-4 border-b border-gray-200">
        <h2 className="text-lg font-semibold text-gray-800">My Jira Tickets</h2>
        {selectedEvent ? (
          <div className="mt-2">
            <p className="text-sm font-medium text-gray-900">{selectedEvent.title}</p>
            {selectedEvent.sessions && selectedEvent.sessions.length > 0 && (
              <div className="mt-2 text-xs text-gray-600 bg-gray-50 p-2 rounded border border-gray-100">
                <p><strong>First joined:</strong> {new Date(selectedEvent.sessions[0].joinedAt).toLocaleTimeString()}</p>
                <p><strong>Joins:</strong> {selectedEvent.sessions.length}</p>
                <p><strong>Total time:</strong> {Math.floor(selectedEvent.duration / 60)} min {selectedEvent.duration % 60} sec</p>
              </div>
            )}
            <p className="text-sm text-blue-600 mt-2">Click a ticket below to link it.</p>
          </div>
        ) : (
          <p className="text-sm text-gray-500 mt-1">Select a meeting on the calendar to link a ticket.</p>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {loading ? (
          <div className="flex justify-center py-8">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
          </div>
        ) : issues.length === 0 ? (
          <p className="text-sm text-gray-500 text-center py-4">No open tickets found.</p>
        ) : (
          issues.map((issue) => (
            <div 
              key={issue.id} 
              className={`p-3 rounded-md border cursor-pointer transition-colors ${
                selectedEvent 
                  ? 'border-gray-200 hover:border-blue-400 hover:bg-blue-50' 
                  : 'border-gray-100 opacity-70 cursor-not-allowed'
              }`}
              onClick={() => selectedEvent && onLinkTicket(issue.key)}
            >
              <div className="flex items-start justify-between">
                <span className="text-xs font-medium text-gray-500">{issue.key}</span>
                {issue.fields?.status?.name === 'Done' ? (
                  <CheckCircle2 className="w-4 h-4 text-green-500" />
                ) : issue.fields?.status?.name === 'In Progress' ? (
                  <Clock className="w-4 h-4 text-blue-500" />
                ) : (
                  <Circle className="w-4 h-4 text-gray-400" />
                )}
              </div>
              <h3 className="text-sm font-medium text-gray-900 mt-1 line-clamp-2">{issue.fields?.summary || 'No summary'}</h3>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
