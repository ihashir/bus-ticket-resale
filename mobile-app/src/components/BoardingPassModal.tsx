import React from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { COLORS, formatDepartureTime, operatorDisplayName } from '../theme/colors';
import { ReplacementTicketResponse } from '../types/marketplace';
import { StatusBadge } from './StatusBadge';

interface BoardingPassModalProps {
  visible: boolean;
  ticketData: ReplacementTicketResponse | null;
  onClose: () => void;
}

const GRID_SIZE = 9;

function buildQrPattern(token: string): boolean[][] {
  const rows: boolean[][] = [];
  for (let r = 0; r < GRID_SIZE; r += 1) {
    const row: boolean[] = [];
    for (let c = 0; c < GRID_SIZE; c += 1) {
      const isCorner =
        (r < 3 && c < 3) || (r < 3 && c >= GRID_SIZE - 3) || (r >= GRID_SIZE - 3 && c < 3);
      if (isCorner) {
        const inner = (r === 1 && c === 1) || (r === 1 && c === GRID_SIZE - 2) || (r === GRID_SIZE - 2 && c === 1);
        const border = r === 0 || c === 0 || r === 2 || c === 2 || r === GRID_SIZE - 1 || c === GRID_SIZE - 1 || r === GRID_SIZE - 3 || c === GRID_SIZE - 3;
        row.push(inner || border);
      } else {
        const charCode = token.charCodeAt((r * GRID_SIZE + c) % Math.max(token.length, 1)) || 65;
        row.push(((charCode + r * 7 + c * 13) % 2) === 0);
      }
    }
    rows.push(row);
  }
  return rows;
}

export function BoardingPassModal({ visible, ticketData, onClose }: BoardingPassModalProps) {
  if (!ticketData) {
    return null;
  }

  const { orderId, replacementTicketId, replacementBoardingToken, ticket } = ticketData;
  const qrRows = buildQrPattern(replacementBoardingToken);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView contentContainerStyle={styles.scrollContent}>
            <View style={styles.passHeader}>
              <View>
                <Text style={styles.eyebrow}>REPLACEMENT BOARDING PASS</Text>
                <Text style={styles.routeTitle}>
                  {ticket.origin} → {ticket.destination}
                </Text>
                <Text style={styles.operatorSub}>
                  {operatorDisplayName(ticket.operatorId)} • Seat {ticket.seatNo}
                </Text>
              </View>
              <StatusBadge status="CONFIRMED" />
            </View>

            <View style={styles.detailsBody}>
              <View style={styles.rowPair}>
                <View style={styles.cell}>
                  <Text style={styles.label}>PASSENGER</Text>
                  <Text style={styles.value}>{ticket.passengerName}</Text>
                </View>
                <View style={styles.cell}>
                  <Text style={styles.label}>DEPARTURE</Text>
                  <Text style={styles.value}>{formatDepartureTime(ticket.departureAt)}</Text>
                </View>
              </View>

              <View style={styles.rowPair}>
                <View style={styles.cell}>
                  <Text style={styles.label}>CNIC</Text>
                  <Text style={styles.monoValue}>{ticket.cnic}</Text>
                </View>
                <View style={styles.cell}>
                  <Text style={styles.label}>MOBILE</Text>
                  <Text style={styles.monoValue}>{ticket.registeredMobile}</Text>
                </View>
              </View>

              <View style={styles.rowPair}>
                <View style={styles.cell}>
                  <Text style={styles.label}>REPLACEMENT TICKET ID</Text>
                  <Text style={styles.monoValue}>{replacementTicketId}</Text>
                </View>
                <View style={styles.cell}>
                  <Text style={styles.label}>ORDER ID</Text>
                  <Text style={styles.monoValue}>{orderId}</Text>
                </View>
              </View>

              <View style={styles.qrSection}>
                <Text style={styles.qrTitle}>QR Boarding Token</Text>
                <View style={styles.qrBox}>
                  {qrRows.map((row, rIdx) => (
                    <View key={`r-${String(rIdx)}`} style={styles.qrRow}>
                      {row.map((filled, cIdx) => (
                        <View
                          key={`c-${String(rIdx)}-${String(cIdx)}`}
                          style={[styles.qrCell, filled ? styles.qrFilled : styles.qrEmpty]}
                        />
                      ))}
                    </View>
                  ))}
                </View>
                <Text style={styles.tokenText} selectable>
                  {replacementBoardingToken}
                </Text>
                <Text style={styles.qrNote}>
                  Original seller ticket invalidated upon atomic operator seat transfer.
                </Text>
              </View>
            </View>

            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <Text style={styles.closeBtnText}>Close Boarding Pass</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    padding: 16,
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    overflow: 'hidden',
    maxHeight: '90%',
  },
  scrollContent: {
    paddingBottom: 16,
  },
  passHeader: {
    backgroundColor: COLORS.navy,
    padding: 18,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  eyebrow: {
    color: '#93C5FD',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  routeTitle: {
    color: COLORS.white,
    fontSize: 20,
    fontWeight: '800',
    marginTop: 4,
  },
  operatorSub: {
    color: '#CBD5E1',
    fontSize: 13,
    marginTop: 3,
  },
  detailsBody: {
    padding: 16,
    gap: 14,
  },
  rowPair: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  cell: {
    flex: 1,
    backgroundColor: COLORS.canvas,
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  label: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.mutedText,
    letterSpacing: 0.5,
  },
  value: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.navy,
    marginTop: 3,
  },
  monoValue: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.navySoft,
    marginTop: 3,
    fontFamily: 'monospace',
  },
  qrSection: {
    alignItems: 'center',
    borderTopWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.border,
    paddingTop: 14,
  },
  qrTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.slateText,
    marginBottom: 8,
  },
  qrBox: {
    padding: 10,
    backgroundColor: COLORS.white,
    borderWidth: 2,
    borderColor: COLORS.navy,
    borderRadius: 10,
  },
  qrRow: {
    flexDirection: 'row',
  },
  qrCell: {
    width: 12,
    height: 12,
  },
  qrFilled: {
    backgroundColor: COLORS.navy,
  },
  qrEmpty: {
    backgroundColor: COLORS.white,
  },
  tokenText: {
    marginTop: 10,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.navy,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    fontFamily: 'monospace',
  },
  qrNote: {
    marginTop: 6,
    fontSize: 11,
    color: COLORS.mutedText,
    textAlign: 'center',
  },
  closeBtn: {
    marginHorizontal: 16,
    marginTop: 4,
    backgroundColor: COLORS.navy,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  closeBtnText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '700',
  },
});
